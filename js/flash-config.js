'use strict';
/* FLASH CODE page · the ready-made vehicle codes
   =====================================================================
   To update a code:
     1. Arduino IDE → board "ESP32 Dev Module", partition "Huge APP (3MB No OTA)".
     2. Sketch → Export Compiled Binary.
     3. Rename  build/…/<name>.ino.bin  to  <name>.bin  and copy it into the  firmware  folder over the old file:
        ESP32 NAND → CQ3_esp_brain.bin · ESP32 Dev Module → CQ3_esp_gen.bin
        (the plain .ino.bin, not merged / bootloader / partitions).
   To add a code: put its .bin in  firmware  and add a line here.
   The version on the card is read from the file itself. */
window.CQ_FIRMWARE = [
  {id:'brain', title:'ESP32 NAND', sub:'Vehicles with the NAND motor board', file:'firmware/CQ3_esp_brain.bin', icon:'i-chip'},
  {id:'gen',   title:'ESP32 Dev Module', sub:'Vehicles with a normal L298N motor driver', file:'firmware/CQ3_esp_gen.bin', icon:'i-motor'}
];
/* start-up files a new ESP32 needs next to the code (ESP32 Dev Module, Huge APP) */
window.CQ_FIRMWARE_BOOT = [[0x1000, 'firmware/bootloader.bin'], [0x8000, 'firmware/partitions.bin'], [0xe000, 'firmware/boot_app0.bin']];
