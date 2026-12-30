/*
  =====================================================================
   COGNO AI-VISION MISSION  -  Robot firmware  aiv-2.7  (block runner)
   by CognoSpace  ·  for CognoQuest
   BOARD: ESP32 NAND, with the NAND-gate motor PCB (4 motor pins)
   Works with the website: main app and Test vehicle page.
  =====================================================================
   Upload this ONCE with the Arduino IDE. After that, teams change their
   robot from the webpage (Code tab) over Bluetooth - no more uploading:
     - Bluetooth name
     - up to 4 HC-SR04 ultrasonic sensors (Front / Left / Right / Back)
     - which key does which move (the webpage reads this back)
     - obstacle rules, e.g. "Right sensor closer than 20 cm -> steer left"
   The program is saved in the ESP32's memory and stays after power off.

   Obstacle rules run HERE on the robot (about every 20-60 ms), so the robot
   reacts even if Bluetooth is slow. By default they work in Auto drive
   (the webpage sends A,1 / A,0); a rule can also be set to "always".

   Board: "ESP32 Dev Module"   Partition: "Huge APP (3MB No OTA)"
   ESP32 Arduino core 2.x or 3.x. No extra libraries needed.

   WIRING (motor pins are fixed)
   L298N through the NAND-gate PCB (4 ESP32 pins instead of 6):
           ENA->GPIO14, IN1->GPIO13   (left motors,  OUT1/OUT2)
           ENB->GPIO27, IN3->GPIO26   (right motors, OUT3/OUT4)
           The NAND gates make IN2 = NOT IN1 and IN4 = NOT IN3 on the PCB.
           Left  motor: IN1 HIGH = forward, LOW  = backward
           Right motor: IN3 LOW  = forward, HIGH = backward
           Remove the ENA/ENB jumpers. L298N GND must join ESP32 GND.
   HC-SR04 (5 V): VCC->5V, GND->GND, TRIG->any free pin,
           ECHO->1 kOhm->ESP32 pin, and 2 kOhm from that ESP32 pin to GND
           (the echo pin sends 5 V; the resistors bring it down to 3.3 V).
   Free pins: TRIG 4 5 15 16 17 18 19 21 22 23 32 33
              ECHO the same, or 34 35 36 39 (input-only pins are fine for ECHO)
   Note: GPIO12 is a boot pin, so it is not offered for sensors.

   COMMANDS (text lines ending in '\n'; from the webpage or the Serial Monitor)
     D,<left>,<right>  drive, each -100..100 (the webpage repeats it every 200 ms)
     S                 stop
     P                 ping  -> PONG
     H                 hello -> I,<firmware>,<name>
     A,1 / A,0         Auto drive on / off (obstacle rules for "auto" work)
     T,1 / T,0         test mode on / off (website: Test vehicle). Obstacle rules pause and the robot reports:
                       C,<pin>=<1 ok|0 stuck>,...   W,<seconds on>,<reset reason>
                       V,<IN1>,-1,<ENA>,<IN3>,-1,<ENB>   real pin levels and PWM (-1 = made by the NAND gate)
     G?                read the saved program -> G,BEGIN ... G,<line> ... G,END,<n>
     G,BEGIN / G,<line> / G,END,<n>   upload a new program
     X                 find the ultrasonic sensors -> X,BEGIN ... X,P,<trig>,<echo>,<cm> ... X,END,<n>
   Program lines:
     N,<name>                         Bluetooth name
     U,<F|L|R|B>,<trig>,<echo>        ultrasonic sensor
     R,<F|L|R|B>,<cm>,<STOP|SLOW|LEFT|RIGHT|BACK>,<ms>,<speed>,<0 auto|1 always>,0
     K,<key>,<move>                   key map (kept for the webpage)
   The robot sends:
     M,<left>,<right>     wheel speeds changed
     W,<seconds on>,<why it started>,<why Bluetooth dropped last time, 0 = first connection>   after H and T,1
     Q,<rssi>             Bluetooth signal, about 1.5x a second
     U,F=<cm>,R=<cm>...   distances, 0 = nothing seen (about 7x a second)
     O,<rule#>,<sensor>,<cm>,<action>   an obstacle rule started
  =====================================================================
*/

#include <Arduino.h>
#include <Preferences.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include "driver/gpio.h"
#include "soc/gpio_reg.h"
#include "esp_system.h"

// ---------- Settings ----------
#define DEFAULT_NAME  "CognoAIV-Car-01"
#define FW_VERSION    "aiv-2.7"
#define SVC_UUID      "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define RX_UUID       "6e400002-b5a3-f393-e0a9-e50e24dcca9e"   // laptop -> ESP32
#define TX_UUID       "6e400003-b5a3-f393-e0a9-e50e24dcca9e"   // ESP32 -> laptop

// Motor pins (fixed) - NAND-gate PCB: IN2 and IN4 are made on the board
#define IN1 13
#define IN3 26
#define ENA 14
#define ENB 27

#define LED_PIN 2            // built-in LED on most ESP32 boards

#define PWM_FREQ 1000
#define PWM_RES  8           // 0-255
#define MIN_PWM  110         // lowest PWM that still turns the wheels on the floor
#define KICK_PWM 255         // short full-power start so the wheels don't stall
#define RAMP_MS  120         // power rises to KICK_PWM in this time: a sudden start pulls the battery down and can restart the ESP32 (Bluetooth drops)
#define KICK_MS  30          // then full power for this long
#define REST_MS  60          // motor off for this long before it turns the other way

#define CMD_TIMEOUT_MS 800   // no drive command for this long -> stop (safety)

#define INVERT_LEFT  false
#define INVERT_RIGHT true     // on this PCB the right motor goes forward with IN3 LOW
#define SWAP_SIDES   false    // motor A = left, motor B = right

#define MAX_SENSORS 4
#define MAX_RULES   8
#define ECHO_TIMEOUT_US 15000   // ~2.5 m
#define SENSOR_GAP_MS   15      // pause between two sensor pings (stops echoes mixing)
#define DIST_SEND_MS    150

// ---------- Program (saved in flash) ----------
struct Sensor { bool on; char id; uint8_t trig, echo; int cm; int hist[3]; uint8_t hi; };
struct ORule  { char sensor; uint8_t cm; uint8_t act; uint16_t ms; uint8_t speed; bool always; };
enum { A_STOP, A_SLOW, A_LEFT, A_RIGHT, A_BACK };
const char* ACT_NAMES[] = {"STOP", "SLOW", "LEFT", "RIGHT", "BACK"};

Sensor sensors[MAX_SENSORS];
int    buzzPin = -1;           // horn buzzer (program line Z,pin). -1 = no buzzer
int    buzzLeft = 0; unsigned long buzzAt = 0;   // beeps still to play (on/off steps)
ORule  rules[MAX_RULES];
int    nRules = 0;
String bleName = DEFAULT_NAME;
String progText;              // the program as text (sent back on G?)
Preferences prefs;

// ---------- BLE ----------
BLEServer*         pServer = nullptr;
BLECharacteristic* pTx     = nullptr;
volatile bool bleConnected = false;
volatile bool connEvent    = false;
volatile bool discEvent    = false;
volatile bool congested    = false;                    // the radio is full: skip live values until it is free again
volatile unsigned long congestAt = 0;
volatile int  lastDrop     = 0;                         // why the last connection ended: 8 = signal lost, 19 = closed by the laptop
esp_bd_addr_t peerAddr;                                 // the connected laptop / tablet
volatile int  rssi = 0;                                // Bluetooth signal of the laptop (-40 = very near ... -95 = nearly lost), 0 = not measured yet
unsigned long tuneAt = 0, advAt = 0;                    // 0 = nothing planned

struct Chunk { uint8_t len; char data[64]; };
QueueHandle_t rxQueue;

// ---------- Motors ----------
struct Motor { uint8_t dir, en, ch; bool invert; int speed; bool starting; unsigned long startAt, offAt; };
Motor mL = {IN1, ENA, 0, INVERT_LEFT,  0, false, 0, 0};
Motor mR = {IN3, ENB, 1, INVERT_RIGHT, 0, false, 0, 0};

String lineBuf, serialBuf;
unsigned long lastCmd = 0;
bool fromSerial = false;          // Serial Monitor tests are not stopped by the safety timer
int cmdL = 0, cmdR = 0;           // what the webpage asks for
int curL = 0, curR = 0;           // what the wheels really do
bool autoMode = false;
bool testMode = false;             // website: Test vehicle (T,1 / T,0)
int  pwmDuty[2] = {0, 0};          // last PWM of ENA, ENB (for the test page)
String pinReport;                  // pin check made at start

// obstacle override
int  ovRule = -1;                 // rule whose move is running now (STOP / LEFT / RIGHT / BACK)
int  ovL = 0, ovR = 0;
unsigned long ovUntil = 0;
bool ovTimed = false;
int  slowCap = 100;
int  lastHit = -1;                // last rule reported to the webpage

// upload buffer
String upBuf; int upLines = 0; bool uploading = false;
bool restartSoon = false; unsigned long restartAt = 0;

void notify(const char* msg);
bool radioBusy();
void notifyS(const String& s) { notify(s.c_str()); }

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
void pwmWrite(uint8_t ch, uint8_t pin, int duty) {
  pwmDuty[ch] = duty;
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(pin, duty);
#else
  ledcWrite(ch, duty);
#endif
}
int dutyFor(int speed) { return map(abs(speed), 0, 100, MIN_PWM, 255); }

// soft start: rest (only when reversing) -> power rises -> short full power -> asked speed
void stepMotor(Motor& m) {
  if (!m.starting) return;
  long t = (long)(millis() - m.startAt);
  if (t < 0) return;                             // still resting, the motor is off
  digitalWrite(m.dir, m.speed > 0 ? HIGH : LOW); // the NAND gate drives the opposite pin
  if (t < RAMP_MS)                pwmWrite(m.ch, m.en, map(t, 0, RAMP_MS, MIN_PWM, KICK_PWM));
  else if (t < RAMP_MS + KICK_MS) pwmWrite(m.ch, m.en, KICK_PWM);
  else { m.starting = false; pwmWrite(m.ch, m.en, dutyFor(m.speed)); }
}
void applyMotor(Motor& m, int speed) {           // speed -100..100
  if (m.invert) speed = -speed;
  if (abs(speed) < 5) {
    pwmWrite(m.ch, m.en, 0);                     // stop = enable off (one direction pin can't stop the motor)
    if (m.speed != 0) m.offAt = millis();
    m.speed = 0; m.starting = false;
    return;
  }
  bool fromStop = m.speed == 0, reversing = !fromStop && ((m.speed > 0) != (speed > 0));
  m.speed = speed;
  if (fromStop || reversing) {
    unsigned long now = millis();
    if (reversing) { pwmWrite(m.ch, m.en, 0); m.offAt = now; }
    bool turns = (digitalRead(m.dir) == HIGH) != (speed > 0);         // the other way than last time
    unsigned long rested = now - m.offAt;
    m.startAt = now + (turns && rested < REST_MS ? REST_MS - rested : 0);
    m.starting = true;
  }
  if (m.starting) stepMotor(m);
  else pwmWrite(m.ch, m.en, dutyFor(speed));
}
void stepMotors() { stepMotor(mL); stepMotor(mR); }
// ---- test page: real pin levels, stuck pins, why the ESP32 restarted ----
void sendPins() {
  char b[40]; snprintf(b, sizeof(b), "V,%d,-1,%d,%d,-1,%d\n", digitalRead(IN1), pwmDuty[0], digitalRead(IN3), pwmDuty[1]); notify(b);
}
void checkPins() {                                // before pwmSetup: each pin HIGH and LOW for a moment, read back
  const uint8_t pins[] = {ENA, IN1, ENB, IN3};
  for (uint8_t p : pins) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  pinReport = "C";
  for (uint8_t p : pins) {
    digitalWrite(p, HIGH); delayMicroseconds(50); bool hi = digitalRead(p) == HIGH;
    digitalWrite(p, LOW);  delayMicroseconds(50); bool lo = digitalRead(p) == LOW;
    pinReport += String(",") + p + "=" + (hi && lo ? "1" : "0");
  }
  pinReport += "\n";
}
const char* resetReason() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON:  return "POWER";
    case ESP_RST_BROWNOUT: return "LOWPOWER";
    case ESP_RST_PANIC: case ESP_RST_INT_WDT: case ESP_RST_TASK_WDT: case ESP_RST_WDT: return "CRASH";
    default: return "OTHER";
  }
}
void sendWhy() {                                  // the website shows why the vehicle went away
  char b[48]; snprintf(b, sizeof(b), "W,%lu,%s,%d\n", millis() / 1000, resetReason(), (int)lastDrop); notify(b);
}
void wheels(int left, int right) {
  left = constrain(left, -100, 100); right = constrain(right, -100, 100);
  if (left == curL && right == curR) return;
  curL = left; curR = right;
  if (SWAP_SIDES) { applyMotor(mL, right); applyMotor(mR, left); }
  else            { applyMotor(mL, left);  applyMotor(mR, right); }
  char b[24]; snprintf(b, sizeof(b), "M,%d,%d\n", left, right); if (!radioBusy()) notify(b);
  if (testMode) sendPins();
}

// =====================================================================
//  Program: parse, save, load
// =====================================================================
bool pinFree(int p) {
  const int bad[] = {ENA, IN1, ENB, IN3, LED_PIN, 12, 0, 1, 3, 6, 7, 8, 9, 10, 11};
  if (p < 0 || p > 39 || p == 20 || p == 24 || (p >= 28 && p <= 31)) return false;
  for (int b : bad) if (p == b) return false;
  return true;
}
bool outputOK(int p) { return pinFree(p) && p < 34; }        // 34-39 are input-only
int sensorIndex(char id) { for (int i = 0; i < MAX_SENSORS; i++) if (sensors[i].on && sensors[i].id == id) return i; return -1; }
int actFromName(const String& s) { for (int i = 0; i < 5; i++) if (s == ACT_NAMES[i]) return i; return -1; }

// split "a,b,c" into parts; returns count
int splitCSV(const String& s, String* out, int maxParts) {
  int n = 0, start = 0;
  for (int i = 0; i <= (int)s.length() && n < maxParts; i++)
    if (i == (int)s.length() || s[i] == ',') { out[n++] = s.substring(start, i); start = i + 1; }
  return n;
}

// Parses a whole program. On error writes the reason in err and changes nothing.
bool parseProgram(const String& text, String& err, bool apply) {
  Sensor ns[MAX_SENSORS]; ORule nr[MAX_RULES]; int nsc = 0, nrc = 0; String name = DEFAULT_NAME;
  memset(ns, 0, sizeof(ns)); memset(nr, 0, sizeof(nr));
  bool used[40]; memset(used, 0, sizeof(used)); int nbz = -1;
  int start = 0;
  for (int i = 0; i <= (int)text.length(); i++) {
    if (i < (int)text.length() && text[i] != '\n') continue;
    String ln = text.substring(start, i); start = i + 1; ln.trim();
    if (!ln.length()) continue;
    String p[8]; int n = splitCSV(ln, p, 8); char k = p[0].length() ? p[0][0] : ' ';
    if (k == 'N' && n >= 2) {
      name = p[1]; name.trim();
      if (name.length() < 3 || name.length() > 24) { err = "Name must be 3-24 letters"; return false; }
    } else if (k == 'U' && n >= 4) {
      if (nsc >= MAX_SENSORS) { err = "Max 4 sensors"; return false; }
      char id = p[1].length() ? p[1][0] : '?'; int t = p[2].toInt(), e = p[3].toInt();
      if (!strchr("FLRB", id)) { err = "Sensor must be F, L, R or B"; return false; }
      for (int j = 0; j < nsc; j++) if (ns[j].id == id) { err = String("Two sensors called ") + id; return false; }
      if (!outputOK(t)) { err = String("TRIG pin ") + t + " can't be used"; return false; }
      if (!pinFree(e)) { err = String("ECHO pin ") + e + " can't be used"; return false; }
      if (t == e || used[t] || used[e]) { err = "A pin is used twice"; return false; }
      used[t] = used[e] = true;
      ns[nsc].on = true; ns[nsc].id = id; ns[nsc].trig = t; ns[nsc].echo = e; nsc++;
    } else if (k == 'R' && n >= 7) {
      if (nrc >= MAX_RULES) { err = "Max 8 obstacle rules"; return false; }
      int a = actFromName(p[3]);
      if (a < 0) { err = "Unknown action " + p[3]; return false; }
      nr[nrc].sensor = p[1].length() ? p[1][0] : '?';
      nr[nrc].cm = constrain(p[2].toInt(), 3, 200);
      nr[nrc].act = a;
      nr[nrc].ms = constrain(p[4].toInt(), 100, 5000);
      nr[nrc].speed = constrain(p[5].toInt(), 15, 100);
      nr[nrc].always = p[6].toInt() == 1;
      bool found = false; for (int j = 0; j < nsc; j++) if (ns[j].id == nr[nrc].sensor) found = true;
      if (!found) { err = String("Rule uses sensor ") + nr[nrc].sensor + " which is not added"; return false; }
      nrc++;
    } else if (k == 'Z' && n >= 2) {
      int z = p[1].toInt();
      if (!outputOK(z)) { err = String("Buzzer pin ") + z + " can't be used"; return false; }
      if (used[z]) { err = "A pin is used twice"; return false; }
      used[z] = true; nbz = z;
    } else if (k == 'K' && n >= 3) {
      // key map: stored for the webpage, nothing to do here
    } else { err = "Unknown line: " + ln; return false; }
  }
  if (!apply) return true;
  for (int i = 0; i < MAX_SENSORS; i++) sensors[i] = ns[i];
  for (int i = 0; i < MAX_SENSORS; i++) if (sensors[i].on) {
    pinMode(sensors[i].trig, OUTPUT); digitalWrite(sensors[i].trig, LOW); pinMode(sensors[i].echo, INPUT);
  }
  if (buzzPin >= 0 && buzzPin != nbz) digitalWrite(buzzPin, LOW);
  buzzPin = nbz; buzzLeft = 0;
  if (buzzPin >= 0) { pinMode(buzzPin, OUTPUT); digitalWrite(buzzPin, LOW); }
  for (int i = 0; i < MAX_RULES; i++) rules[i] = nr[i];
  nRules = nrc; bleName = name; progText = text;
  ovRule = -1; ovTimed = false; slowCap = 100; lastHit = -1;
  return true;
}
String defaultProgram() {
  return String("N,") + DEFAULT_NAME + "\n";   // empty program: only the fixed motor driver pins
}
void loadProgram() {
  prefs.begin("cogno", true);
  String t = prefs.getString("prog", "");
  prefs.end();
  String err;
  if (!t.length() || !parseProgram(t, err, true)) parseProgram(defaultProgram(), err, true);
}
void sendProgram() {
  notify("G,BEGIN\n");
  int start = 0, n = 0;
  for (int i = 0; i <= (int)progText.length(); i++) {
    if (i < (int)progText.length() && progText[i] != '\n') continue;
    String ln = progText.substring(start, i); start = i + 1; ln.trim();
    if (!ln.length()) continue;
    notifyS("G," + ln + "\n"); n++; delay(4);
  }
  notifyS("G,END," + String(n) + "\n");
}

// =====================================================================
//  Ultrasonic sensors (one ping per loop, round robin)
// =====================================================================
int sensorTurn = 0; unsigned long lastPing = 0, lastDistSend = 0;
int median3(int a, int b, int c) { return max(min(a, b), min(max(a, b), c)); }
void readOneSensor() {
  if (millis() - lastPing < SENSOR_GAP_MS) return;
  for (int k = 0; k < MAX_SENSORS; k++) {
    sensorTurn = (sensorTurn + 1) % MAX_SENSORS;
    Sensor& s = sensors[sensorTurn];
    if (!s.on) continue;
    digitalWrite(s.trig, LOW); delayMicroseconds(2);
    digitalWrite(s.trig, HIGH); delayMicroseconds(10);
    digitalWrite(s.trig, LOW);
    unsigned long us = pulseIn(s.echo, HIGH, ECHO_TIMEOUT_US);
    int cm = us ? (int)(us / 58) : 0;                    // 0 = nothing seen
    if (cm > 250) cm = 0;
    s.hist[s.hi] = cm; s.hi = (s.hi + 1) % 3;
    s.cm = median3(s.hist[0], s.hist[1], s.hist[2]);     // ignores one odd reading
    lastPing = millis();
    return;
  }
}
void sendDistances() {
  if (!bleConnected || radioBusy() || millis() - lastDistSend < DIST_SEND_MS) return;
  String m = "U"; bool any = false;
  for (int i = 0; i < MAX_SENSORS; i++) if (sensors[i].on) { m += ","; m += sensors[i].id; m += "="; m += sensors[i].cm; any = true; }
  if (!any) return;
  lastDistSend = millis(); m += "\n"; notifyS(m);
}

// =====================================================================
//  Find the ultrasonic sensors by themselves (command X)
//  Every free pin is pulsed like a TRIG pin while all other free pins are
//  watched. The pin that answers like an HC-SR04 echo, three times in a
//  row, is that sensor's ECHO pin. Motor, boot and USB pins are skipped
//  (see pinFree). The vehicle stands still while it searches (2-4 s).
// =====================================================================
uint64_t readPins() {                                    // all 40 pins in one go
  return (uint64_t)REG_READ(GPIO_IN_REG) | ((uint64_t)(REG_READ(GPIO_IN1_REG) & 0xFF) << 32);
}
bool scanOK(int p) {
  if (!pinFree(p) || p == 12 || p == 37 || p == 38 || p == buzzPin) return false;   // never pulse the buzzer pin     // 12 = boot pin, 37/38 are not on the board
  if ((p == 16 || p == 17) && psramFound()) return false;             // used by the memory chip on WROVER boards
  return true;
}
void idlePin(int p) { pinMode(p, p < 34 ? INPUT_PULLDOWN : INPUT); }  // 34-39 have no pull-down

// one ping on trig: returns the pins that answered, cm = distance (0 = nothing in range)
uint64_t pingPins(int trig, uint64_t watch, int& cm) {
  cm = 0;
  digitalWrite(trig, HIGH); delayMicroseconds(12); digitalWrite(trig, LOW);
  delayMicroseconds(40);
  watch &= ~readPins();                                  // already high = not an echo (a real one starts later)
  unsigned long t0 = micros();
  while (micros() - t0 < 3500) {
    if (!(readPins() & watch)) continue;
    unsigned long rise = micros();
    delayMicroseconds(60);                               // a short spike is noise
    uint64_t v = readPins() & watch;
    if (!v) continue;
    while ((readPins() & v) && micros() - rise < 45000) { }
    int d = (int)((micros() - rise) / 58);
    cm = d > 250 ? 0 : d;
    return v;
  }
  return 0;
}
void waitQuiet(uint64_t pins) {                          // some sensors hold ECHO high for 200 ms when they see nothing
  unsigned long t0 = millis();
  while ((readPins() & pins) && millis() - t0 < 250) delay(1);
  delay(50);
}
void scanSensors() {
  if (uploading) { notify("X,ERR,An upload is running\n"); return; }
  cmdL = cmdR = 0; autoMode = false; ovRule = -1; ovTimed = false; slowCap = 100;
  wheels(0, 0);
  notify("X,BEGIN\n");
  uint64_t all = 0;
  for (int p = 0; p < 40; p++) if (scanOK(p)) { all |= 1ULL << p; idlePin(p); }
  delay(60);
  uint64_t left = all; int found = 0;
  for (int t = 0; t < 34 && found < MAX_SENSORS; t++) {
    if (!(left & (1ULL << t)) || !outputOK(t)) continue;
    digitalWrite(t, LOW); pinMode(t, OUTPUT);
    gpio_set_drive_capability((gpio_num_t)t, GPIO_DRIVE_CAP_0);       // weakest drive: safe if this is really an ECHO pin
    digitalWrite(t, LOW); delay(60);
    uint64_t cand = left & ~(1ULL << t); int cm = 0;
    for (int i = 0; i < 3 && cand; i++) {                             // the same pin must answer 3 times
      uint64_t v = pingPins(t, cand, cm);
      if (!v && i == 0) { delay(30); v = pingPins(t, cand, cm); }     // a sensor may miss the very first ping
      cand &= v;
      if (cand) waitQuiet(cand);
    }
    gpio_set_drive_capability((gpio_num_t)t, GPIO_DRIVE_CAP_2);
    idlePin(t);
    if (!cand) continue;
    int e = -1; for (int p = 0; p < 40 && e < 0; p++) if (cand & (1ULL << p)) e = p;
    left &= ~((1ULL << t) | (1ULL << e)); found++;
    char b[32]; snprintf(b, sizeof(b), "X,P,%d,%d,%d\n", t, e, cm); notify(b); delay(4);
  }
  for (int p = 0; p < 40; p++) if (all & (1ULL << p)) pinMode(p, INPUT);
  for (int i = 0; i < MAX_SENSORS; i++) if (sensors[i].on) {          // back to the saved sensors
    pinMode(sensors[i].trig, OUTPUT); digitalWrite(sensors[i].trig, LOW); pinMode(sensors[i].echo, INPUT);
    for (int k = 0; k < 3; k++) sensors[i].hist[k] = 0;
    sensors[i].cm = 0;
  }
  lastCmd = millis();
  char b[16]; snprintf(b, sizeof(b), "X,END,%d\n", found); notify(b);
}
// =====================================================================
//  Obstacle rules (run on the robot)
// =====================================================================
// Front / Left / Right sensors matter when the robot drives forward,
// the Back sensor when it reverses. Spinning on the spot is always allowed,
// so the robot can turn away from a wall.
bool movingToward(char id, int l, int r) {
  int fwd = l + r;
  if (id == 'B') return fwd < -10;
  return fwd > 10;
}
void checkRules() {
  if (testMode) { ovRule = -1; ovTimed = false; slowCap = 100; lastHit = -1; return; }   // the test page drives without obstacle rules
  unsigned long now = millis();
  if (ovRule >= 0 && ovTimed) {
    if (now < ovUntil) return;                                // a timed move is still running
    ovRule = -1; ovTimed = false; lastHit = -1;               // finished: look again
  }
  int hit = -1, hitCm = 0;
  for (int i = 0; i < nRules; i++) {
    ORule& r = rules[i];
    if (!r.always && !autoMode) continue;
    int si = sensorIndex(r.sensor); if (si < 0) continue;
    int cm = sensors[si].cm;
    if (cm <= 0 || cm >= r.cm) continue;
    if (!movingToward(r.sensor, cmdL, cmdR)) continue;
    hit = i; hitCm = cm; break;                               // first rule in the list wins
  }
  slowCap = 100;
  if (hit < 0) { ovRule = -1; lastHit = -1; return; }
  ORule& r = rules[hit];
  int sp = r.speed;
  switch (r.act) {
    case A_STOP:  ovRule = hit; ovL = 0; ovR = 0; ovTimed = false; break;
    case A_SLOW:  ovRule = -1; slowCap = sp; break;
    case A_LEFT:  ovRule = hit; ovL = -sp; ovR = sp;  ovTimed = true; ovUntil = now + r.ms; break;
    case A_RIGHT: ovRule = hit; ovL = sp;  ovR = -sp; ovTimed = true; ovUntil = now + r.ms; break;
    case A_BACK:  ovRule = hit; ovL = -sp; ovR = -sp; ovTimed = true; ovUntil = now + r.ms; break;
  }
  if (hit != lastHit) {
    char b[48]; snprintf(b, sizeof(b), "O,%d,%c,%d,%s\n", hit + 1, r.sensor, hitCm, ACT_NAMES[r.act]); notify(b);
    lastHit = hit;
  }
}
void driveOutput() {
  int l = cmdL, r = cmdR;
  if (ovRule >= 0) { l = ovL; r = ovR; }
  else if (slowCap < 100) {
    int m = max(abs(l), abs(r));
    if (m > slowCap) { l = l * slowCap / m; r = r * slowCap / m; }
  }
  wheels(l, r);
}

// =====================================================================
//  BLE (callbacks stay tiny - real work happens in loop())
// =====================================================================
class ServerCB : public BLEServerCallbacks {
  void onConnect(BLEServer* s, esp_ble_gatts_cb_param_t* param) {
    memcpy(peerAddr, param->connect.remote_bda, sizeof(peerAddr));   // the speed is set later (loop), not in the middle of connecting
    congested = false; bleConnected = true; connEvent = true;
  }
  void onDisconnect(BLEServer* s, esp_ble_gatts_cb_param_t* param) { bleConnected = false; congested = false; lastDrop = param->disconnect.reason; discEvent = true; }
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
void onGap(esp_gap_ble_cb_event_t e, esp_ble_gap_cb_param_t* p) {   // answer of esp_ble_gap_read_rssi
  if (e == ESP_GAP_BLE_READ_RSSI_COMPLETE_EVT && p->read_rssi_cmpl.status == ESP_BT_STATUS_SUCCESS) rssi = p->read_rssi_cmpl.rssi;
}
void onGatts(esp_gatts_cb_event_t e, esp_gatt_if_t, esp_ble_gatts_cb_param_t* p) {
  if (e == ESP_GATTS_CONGEST_EVT) { congested = p->congest.congested; congestAt = millis(); }
}
// live values (distances, wheel speeds, signal) are sent again soon: on a weak link they must not pile up and fill the memory
bool radioBusy() {
  if (congested && millis() - congestAt > 3000) congested = false;   // never stay silent for ever
  return congested;
}
void notify(const char* msg) {
  if (fromSerial) Serial.print(msg);
  if (!bleConnected || !pTx) return;
  // Some Android tablets take only 20 letters per message: send long lines in pieces (the website joins them)
  int len = strlen(msg), part = (int)pServer->getPeerMTU(pServer->getConnId()) - 3;
  part = constrain(part, 20, 180);
  for (int i = 0; i < len && bleConnected; i += part) {
    if (i) delay(3);
    pTx->setValue((uint8_t*)msg + i, min(part, len - i));
    pTx->notify();
  }
}
void bleSetup() {
  BLEDevice::init(bleName.c_str());
  BLEDevice::setCustomGapHandler(onGap);
  BLEDevice::setCustomGattsHandler(onGatts);
  BLEDevice::setPower(ESP_PWR_LVL_P9);
  BLEDevice::setMTU(185);
  pServer = BLEDevice::createServer();
  pServer->setCallbacks(new ServerCB());
  BLEService* svc = pServer->createService(SVC_UUID);
  pTx = svc->createCharacteristic(TX_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  pTx->addDescriptor(new BLE2902());
  BLECharacteristic* rx = svc->createCharacteristic(RX_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCB());
  svc->start();
  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SVC_UUID);
  adv->setScanResponse(true);
  adv->setMinInterval(0x20); adv->setMaxInterval(0x30);   // advertise every 20-30 ms = found quickly
  adv->setMinPreferred(0x0C); adv->setMaxPreferred(0x18);
  BLEDevice::startAdvertising();
}

// =====================================================================
//  Commands (same parser for BLE and the Serial Monitor)
// =====================================================================
void handleProgramLine(const String& s) {          // s starts with "G"
  if (s == "G?") { sendProgram(); return; }
  if (s.length() < 3) return;
  String rest = s.substring(2);
  if (rest == "BEGIN") { upBuf = ""; upLines = 0; uploading = true; return; }
  if (rest.startsWith("END")) {
    if (!uploading) { notify("G,ERR,No upload started\n"); return; }
    uploading = false;
    int want = rest.length() > 4 ? rest.substring(4).toInt() : upLines;
    if (want != upLines) { notifyS("G,ERR,Got " + String(upLines) + " of " + String(want) + " lines - try again\n"); return; }
    String err; String oldName = bleName;
    if (!parseProgram(upBuf, err, true)) { notifyS("G,ERR," + err + "\n"); return; }
    prefs.begin("cogno", false); prefs.putString("prog", upBuf); prefs.end();
    notifyS("G,OK," + String(upLines) + "\n");
    Serial.println("New program saved");
    if (bleName != oldName) {                     // a new name needs a restart to advertise it
      notifyS("G,RESTART," + bleName + "\n");
      restartSoon = true; restartAt = millis() + 600;
    }
    return;
  }
  if (uploading) {
    if (upBuf.length() + rest.length() > 1500) { uploading = false; notify("G,ERR,Program too long\n"); return; }
    upBuf += rest; upBuf += "\n"; upLines++;
  }
}
void handleLine(String s) {
  s.trim(); if (!s.length()) return;
  char k = toupper(s[0]);
  if (k == 'D') {
    int c1 = s.indexOf(','), c2 = s.indexOf(',', c1 + 1);
    if (c1 < 0 || c2 < 0) return;
    cmdL = constrain(s.substring(c1 + 1, c2).toInt(), -100, 100);
    cmdR = constrain(s.substring(c2 + 1).toInt(), -100, 100);
    lastCmd = millis();
  }
  else if (k == 'S') { cmdL = cmdR = 0; ovRule = -1; ovTimed = false; lastHit = -1; lastCmd = millis(); }
  else if (k == 'P') { lastCmd = millis(); notify("PONG\n"); }
  else if (k == 'H') { notifyS("I," FW_VERSION "," + bleName + "\n"); delay(4); sendWhy(); }
  else if (k == 'A') { autoMode = s.length() > 2 && s[2] == '1'; }
  else if (k == 'T') {
    testMode = s.length() > 2 && s[2] == '1'; cmdL = cmdR = 0;
    if (testMode) { notifyS(pinReport); delay(4); sendWhy(); delay(4); sendPins(); }
  }
  else if (k == 'X') scanSensors();
  else if (k == 'Z') { int b = s.length() > 2 ? s.substring(2).toInt() : 1; if (buzzPin >= 0) { buzzLeft = constrain(b, 1, 5) * 2; buzzAt = 0; } }   // Z,n = honk n times
  else if (k == 'G') handleProgramLine(s);
}
void feed(String& buf, char c) {
  if (c == '\n') { handleLine(buf); buf = ""; }
  else if (c != '\r' && buf.length() < 120) buf += c;
}

// =====================================================================
//  Setup / Loop
// =====================================================================
void setup() {
  Serial.begin(115200);
  pinMode(IN1, OUTPUT); pinMode(IN3, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  checkPins();
  pwmSetup();
  wheels(0, 0);
  loadProgram();
  rxQueue = xQueueCreate(64, sizeof(Chunk));
  bleSetup(); advAt = millis() + 10000;
  Serial.print("Cogno AI-Vision robot " FW_VERSION " ready - BLE: "); Serial.println(bleName.c_str());
  Serial.println("Test: D,60,60 forward | S stop | G? show program   [Serial Monitor: Newline]");
}

void loop() {
  Chunk ch;
  while (xQueueReceive(rxQueue, &ch, 0) == pdTRUE)
    for (uint8_t i = 0; i < ch.len; i++) { fromSerial = false; feed(lineBuf, ch.data[i]); }
  while (Serial.available()) { fromSerial = true; feed(serialBuf, (char)Serial.read()); }

  if (connEvent) {
    connEvent = false; rssi = 0; lineBuf = ""; lastCmd = millis(); tuneAt = millis() + 3000; advAt = 0;
    Serial.println("Laptop connected");
    notify("READY\n");
  }
  if (discEvent) {
    discEvent = false; cmdL = cmdR = 0; autoMode = false; testMode = false; ovRule = -1; ovTimed = false; uploading = false;
    Serial.printf("Laptop disconnected (reason %d) - advertising again\n", (int)lastDrop);
    tuneAt = 0; advAt = millis() + 300;              // a short pause first, or the vehicle may stay hidden
  }
  if (advAt && millis() >= advAt) { advAt = 0; if (!bleConnected) { BLEDevice::startAdvertising(); advAt = millis() + 10000; } }   // again every 10 s: one failed start must not hide the vehicle
  if (tuneAt && millis() >= tuneAt) { tuneAt = 0; if (bleConnected) pServer->updateConnParams(peerAddr, 12, 24, 0, 600); }   // 15-30 ms = low delay; 6 s without radio before the link is dropped (the wheels still stop after 0.8 s)

  // safety: the webpage repeats D every ~200 ms while the robot moves
  if (!fromSerial && (cmdL != 0 || cmdR != 0) && millis() - lastCmd > CMD_TIMEOUT_MS) {
    cmdL = cmdR = 0; ovRule = -1; ovTimed = false; Serial.println("Safety stop: no command");
  }

  readOneSensor();
  checkRules();
  if (cmdL == 0 && cmdR == 0) { ovRule = -1; ovTimed = false; }   // the driver stopped = stop
  driveOutput();
  stepMotors();
  sendDistances();
  static unsigned long lastSig = 0;                  // signal strength for the website, about 1.5 times a second
  if (bleConnected && millis() - lastSig > 700) {
    lastSig = millis();
    if (rssi < 0 && !radioBusy()) { char b[12]; snprintf(b, sizeof(b), "Q,%d\n", (int)rssi); notify(b); }
    esp_ble_gap_read_rssi(peerAddr);
  }
  static unsigned long lastPins = 0;                 // test page: pin levels twice a second while the wheels turn
  if (testMode && (curL || curR) && millis() - lastPins > 500) { lastPins = millis(); sendPins(); }

  // horn buzzer: n beeps, 220 ms on / 160 ms off, without stopping the loop
  if (buzzPin >= 0 && buzzLeft > 0 && millis() >= buzzAt) {
    bool on = buzzLeft % 2 == 0; digitalWrite(buzzPin, on ? HIGH : LOW);
    buzzAt = millis() + (on ? 220 : 160); buzzLeft--;
  }

  if (restartSoon && millis() > restartAt) { wheels(0, 0); delay(50); ESP.restart(); }

  digitalWrite(LED_PIN, bleConnected ? HIGH : ((millis() / 400) % 2));
  delay(1);
}
