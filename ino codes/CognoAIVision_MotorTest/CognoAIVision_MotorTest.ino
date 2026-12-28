/*
  =====================================================================
   COGNO AI-VISION MISSION  -  MOTOR + BLUETOOTH TEST CODE  test-1.0
   by CognoSpace  -  for CognoQuest
  =====================================================================
   Use this to check a new or broken vehicle: ESP32, motor driver, motors
   and Bluetooth. Same motor pins and directions as CQ3_esp_gen.ino.

   1. Lift the vehicle so the wheels turn freely.
   2. Upload this code, open the website, press "Test vehicle", connect.
   3. When everything works, upload the normal code (CQ3_esp_gen.ino) again.
      The commands saved on the vehicle are not touched by this test.

   Board: "ESP32 Dev Module"   Partition: "Huge APP (3MB No OTA)"

   WIRING (normal L298N, 6 pins - the same as CQ3_esp_gen.ino)
     Driver side A : ENA->GPIO13, IN1->GPIO12, IN2->GPIO14   OUT1/OUT2 = RIGHT wheels
     Driver side B : ENB->GPIO25, IN3->GPIO27, IN4->GPIO26   OUT3/OUT4 = LEFT wheels
     (SWAP_SIDES is true, as in the normal code)
     Remove the ENA/ENB jumpers. L298N GND must join ESP32 GND.
     GPIO12 is a boot pin: if uploading fails, unplug IN1 while uploading.

   WITHOUT THE WEBSITE: Serial Monitor, 115200, "Newline"
     T        test every movement, one after another
     D,60,60  drive (left, right: -100..100)      S  stop

   The ESP32 LED: blinking = waiting for Bluetooth, on = connected.

   COMMANDS  D,<l>,<r>  S  P  H  T    (D must repeat within 800 ms over Bluetooth)
   ANSWERS   I,<version>,<name>   PONG   M,<l>,<r>
     C,<pin>=<1 ok|0 stuck>,...            pin check made at start
     V,<IN1>,<IN2>,<ENA>,<IN3>,<IN4>,<ENB> real pin levels (0/1) and PWM (0-255)
     W,<seconds on>,<reset reason>         POWER = power on, LOWPOWER = brownout, CRASH, OTHER
     T,<step>,<name> ... T,END             steps of the T test
  =====================================================================
*/

#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include "esp_system.h"

#define BLE_NAME      "CognoAIV-Test"
#define FW_VERSION    "test-1.0"
#define SVC_UUID      "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define RX_UUID       "6e400002-b5a3-f393-e0a9-e50e24dcca9e"   // laptop -> ESP32
#define TX_UUID       "6e400003-b5a3-f393-e0a9-e50e24dcca9e"   // ESP32 -> laptop

// ---------- Same as CQ3_esp_gen.ino ----------
#define ENA 13
#define IN1 12
#define IN2 14
#define ENB 25
#define IN3 27
#define IN4 26
#define LED_PIN 2
#define PWM_FREQ 1000
#define PWM_RES  8
#define MIN_PWM  110
#define KICK_PWM 255
#define KICK_MS  60
#define CMD_TIMEOUT_MS 800
#define INVERT_LEFT  false
#define INVERT_RIGHT false
#define SWAP_SIDES   true

struct Motor { uint8_t a, b, en, ch; bool invert; int speed; unsigned long kickUntil; int duty; };
Motor mA = {IN1, IN2, ENA, 0, INVERT_LEFT,  0, 0, 0};
Motor mB = {IN3, IN4, ENB, 1, INVERT_RIGHT, 0, 0, 0};

// ---------- Bluetooth ----------
BLECharacteristic* pTx = nullptr;
volatile bool bleConnected = false, connEvent = false, discEvent = false;
struct Chunk { uint8_t len; char data[64]; };
QueueHandle_t rxQueue;

String lineBuf, serialBuf, pinReport;
bool fromSerial = false;
int cmdL = 0, cmdR = 0, curL = 0, curR = 0;
unsigned long lastCmd = 0;

void notify(const String& s) {
  Serial.print(s);
  if (!bleConnected || !pTx) return;
  pTx->setValue((uint8_t*)s.c_str(), s.length());
  pTx->notify();
}

// =====================================================================
//  Motors
// =====================================================================
void pwmSetup() {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(ENA, PWM_FREQ, PWM_RES);
  ledcAttach(ENB, PWM_FREQ, PWM_RES);
#else
  ledcSetup(0, PWM_FREQ, PWM_RES); ledcAttachPin(ENA, 0);
  ledcSetup(1, PWM_FREQ, PWM_RES); ledcAttachPin(ENB, 1);
#endif
}
void pwmWrite(Motor& m, int duty) {
  m.duty = duty;
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(m.en, duty);
#else
  ledcWrite(m.ch, duty);
#endif
}
int dutyFor(int speed) { return map(abs(speed), 0, 100, MIN_PWM, 255); }

void applyMotor(Motor& m, int speed) {           // speed -100..100
  if (m.invert) speed = -speed;
  if (abs(speed) < 5) {
    digitalWrite(m.a, LOW); digitalWrite(m.b, LOW); pwmWrite(m, 0);
    m.speed = 0; m.kickUntil = 0;
    return;
  }
  bool starting = (m.speed == 0) || ((m.speed > 0) != (speed > 0));
  digitalWrite(m.a, speed > 0 ? HIGH : LOW);
  digitalWrite(m.b, speed > 0 ? LOW : HIGH);
  if (starting) { m.kickUntil = millis() + KICK_MS; pwmWrite(m, KICK_PWM); }
  else if (millis() >= m.kickUntil) pwmWrite(m, dutyFor(speed));
  m.speed = speed;
}
void endKicks() {
  Motor* ms[2] = {&mA, &mB};
  for (Motor* m : ms)
    if (m->kickUntil && millis() >= m->kickUntil) { m->kickUntil = 0; if (m->speed != 0) pwmWrite(*m, dutyFor(m->speed)); }
}
void sendPins() {                                 // the real levels, read back from the pins
  notify(String("V,") + digitalRead(IN1) + "," + digitalRead(IN2) + "," + mA.duty + "," + digitalRead(IN3) + "," + digitalRead(IN4) + "," + mB.duty + "\n");
}
void wheels(int left, int right) {
  left = constrain(left, -100, 100); right = constrain(right, -100, 100);
  if (left == curL && right == curR) return;
  curL = left; curR = right;
  if (SWAP_SIDES) { applyMotor(mA, right); applyMotor(mB, left); }
  else            { applyMotor(mA, left);  applyMotor(mB, right); }
  notify(String("M,") + left + "," + right + "\n");
  sendPins();
}

// Is a pin stuck? Each one is set HIGH and LOW for a moment and read back.
// (Finds a pin shorted to GND or 3.3 V. It cannot see a loose wire.)
void checkPins() {
  const uint8_t pins[] = {ENA, IN1, IN2, ENB, IN3, IN4};
  for (uint8_t p : pins) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  pinReport = "C";
  for (uint8_t p : pins) {
    digitalWrite(p, HIGH); delayMicroseconds(50); bool hi = digitalRead(p) == HIGH;
    digitalWrite(p, LOW);  delayMicroseconds(50); bool lo = digitalRead(p) == LOW;
    pinReport += String(",") + p + "=" + (hi && lo ? "1" : "0");
  }
  pinReport += "\n";
}

// =====================================================================
//  T = every movement, one after another (does not block the loop)
// =====================================================================
struct Step { const char* name; int l, r; };
const Step STEPS[] = {
  {"Left wheel forward", 60, 0},  {"Left wheel backward", -60, 0},
  {"Right wheel forward", 0, 60}, {"Right wheel backward", 0, -60},
  {"Forward", 60, 60},            {"Backward", -60, -60},
  {"Spin left", -60, 60},         {"Spin right", 60, -60},
};
const int N_STEPS = sizeof(STEPS) / sizeof(STEPS[0]);
#define STEP_MS 1500
#define REST_MS 500
int  tStep = -1; bool tRest = false; unsigned long tAt = 0;

void testStart() { tStep = 0; tRest = true; tAt = millis(); cmdL = cmdR = 0; }
void testStop()  { if (tStep >= 0) { tStep = -1; notify("T,END\n"); } }
void testTick() {
  if (tStep < 0 || (long)(millis() - tAt) < 0) return;
  if (tRest) {
    const Step& s = STEPS[tStep];
    notify(String("T,") + (tStep + 1) + "," + s.name + "\n");
    cmdL = s.l; cmdR = s.r; tRest = false; tAt = millis() + STEP_MS;
  } else {
    cmdL = cmdR = 0; tRest = true; tAt = millis() + REST_MS;
    if (++tStep >= N_STEPS) testStop();
  }
}

// =====================================================================
//  Commands
// =====================================================================
const char* resetReason() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON:  return "POWER";
    case ESP_RST_BROWNOUT: return "LOWPOWER";
    case ESP_RST_PANIC: case ESP_RST_INT_WDT: case ESP_RST_TASK_WDT: case ESP_RST_WDT: return "CRASH";
    default: return "OTHER";
  }
}
void handleLine(String s) {
  s.trim(); if (!s.length()) return;
  char k = toupper(s[0]);
  if (k == 'D') {
    int c1 = s.indexOf(','), c2 = s.indexOf(',', c1 + 1);
    if (c1 < 0 || c2 < 0) return;
    testStop();
    cmdL = constrain(s.substring(c1 + 1, c2).toInt(), -100, 100);
    cmdR = constrain(s.substring(c2 + 1).toInt(), -100, 100);
    lastCmd = millis();
  }
  else if (k == 'S') { testStop(); cmdL = cmdR = 0; }
  else if (k == 'P') notify("PONG\n");
  else if (k == 'T') testStart();
  else if (k == 'H') {
    notify("I," FW_VERSION "," BLE_NAME "\n"); delay(4);
    notify(pinReport); delay(4);
    notify(String("W,") + millis() / 1000 + "," + resetReason() + "\n"); delay(4);
    sendPins();
  }
}
void feed(String& buf, char c) {
  if (c == '\n') { handleLine(buf); buf = ""; }
  else if (c != '\r' && buf.length() < 60) buf += c;
}

// =====================================================================
//  Bluetooth
// =====================================================================
class ServerCB : public BLEServerCallbacks {
  void onConnect(BLEServer* s) { bleConnected = true; connEvent = true; }
  void onDisconnect(BLEServer* s) { bleConnected = false; discEvent = true; }
};
class RxCB : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) {
    auto v = c->getValue();                       // std::string (core 2.x) or String (core 3.x)
    size_t n = v.length(); const char* p = v.c_str();
    for (size_t i = 0; i < n; ) {
      Chunk ch; size_t take = (n - i > sizeof(ch.data)) ? sizeof(ch.data) : (n - i);
      memcpy(ch.data, p + i, take); ch.len = (uint8_t)take;
      xQueueSend(rxQueue, &ch, 0); i += take;
    }
  }
};
void bleSetup() {
  BLEDevice::init(BLE_NAME);
  BLEDevice::setMTU(185);
  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new ServerCB());
  BLEService* svc = server->createService(SVC_UUID);
  pTx = svc->createCharacteristic(TX_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  pTx->addDescriptor(new BLE2902());
  BLECharacteristic* rx = svc->createCharacteristic(RX_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCB());
  svc->start();
  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SVC_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
}

// =====================================================================
//  Setup / Loop
// =====================================================================
void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  checkPins();
  pwmSetup();
  applyMotor(mA, 0); applyMotor(mB, 0);
  rxQueue = xQueueCreate(64, sizeof(Chunk));
  bleSetup();
  Serial.println("\nCogno motor test " FW_VERSION " ready - Bluetooth name: " BLE_NAME);
  Serial.print("Pin check (1 = ok, 0 = stuck): "); Serial.print(pinReport);
  Serial.print("Last restart: "); Serial.println(resetReason());
  Serial.println("Lift the wheels, then type  T  to test every movement.  S = stop");
}

void loop() {
  Chunk ch;
  while (xQueueReceive(rxQueue, &ch, 0) == pdTRUE)
    for (uint8_t i = 0; i < ch.len; i++) { fromSerial = false; feed(lineBuf, ch.data[i]); }
  while (Serial.available()) { fromSerial = true; feed(serialBuf, (char)Serial.read()); }

  if (connEvent) { connEvent = false; Serial.println("Bluetooth connected"); }
  if (discEvent) {
    discEvent = false; lineBuf = ""; tStep = -1; cmdL = cmdR = 0;
    Serial.println("Bluetooth disconnected - waiting again");
    BLEDevice::startAdvertising();
  }

  // safety: over Bluetooth the website repeats D while the wheels turn
  if (tStep < 0 && !fromSerial && (cmdL || cmdR) && millis() - lastCmd > CMD_TIMEOUT_MS) { cmdL = cmdR = 0; Serial.println("Safety stop: no command"); }

  testTick();
  wheels(cmdL, cmdR);
  endKicks();

  static unsigned long lastV = 0;                 // pin levels twice a second while the wheels turn
  if ((curL || curR) && millis() - lastV > 500) { lastV = millis(); sendPins(); }

  digitalWrite(LED_PIN, bleConnected ? HIGH : ((millis() / 400) % 2));
  delay(1);
}
