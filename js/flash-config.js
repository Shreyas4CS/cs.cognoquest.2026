'use strict';
/* FLASH CODE page · the ready-made vehicle codes
   =====================================================================
   To update a code:
     1. Arduino IDE → board "ESP32 Dev Module", partition "Huge APP (3MB No OTA)".
     2. Sketch → Export Compiled Binary.
     3. Rename  build/…/<name>.ino.bin  to  firmware.bin  and copy it over the old one in the board's folder:
        ESP32 Motor Board → firmware/esp32-nand/firmware.bin · ESP32 Dev Module → firmware/esp32-dev-module/firmware.bin
        (the .ino.bin or the .ino.merged.bin, not bootloader / partitions).
   To add a board: make a new folder in  firmware , put its firmware.bin inside and add a line here.
   firmware/boot  holds the start-up files for every board: leave it as it is.
   The version on the card is read from the file itself. */
window.CQ_FIRMWARE = [
  {id:'brain', title:'ESP32 Motor Board', sub:'Vehicles with the motor board (4 motor pins)', file:'firmware/esp32-nand/firmware.bin', icon:'i-chip'},
  {id:'gen',   title:'ESP32 Dev Module', sub:'Vehicles with an L298N motor driver', file:'firmware/esp32-dev-module/firmware.bin', icon:'i-motor'}
];
/* start-up files a new ESP32 needs next to the code (ESP32 Dev Module, Huge APP) */
window.CQ_FIRMWARE_BOOT = [[0x1000, 'firmware/boot/bootloader.bin'], [0x8000, 'firmware/boot/partitions.bin'], [0xe000, 'firmware/boot/boot_app0.bin']];
