# Assembly – handheld seeker

![Seeker assembly](images/assembly_seeker.png)

## What you need

- Plastic junction box (*boîte de dérivation*) about 150 × 110 × 70 mm
- Full-size breadboard (830 points), jumper wires (male–male, male–female)
- USB power bank (slim) + short USB cable, velcro strips
- SMA pigtail or panel-mount SMA so the LoRa antenna sits on the box wall
- Drill / cutter for: LCD window, button hole, buzzer hole, LED hole, antenna hole, USB slot

## Step by step

1. **Bench first, box later.** Wire everything on the breadboard on the table, following `wiring_seeker.png`. Do not mount anything yet.
2. **Power test.** Screw the antenna onto the LoRa module, plug the ESP32 into your laptop, upload the seeker firmware, open the serial monitor at 115200.
3. **Self-test.** Type `x`. You want:
   `SELFTEST lcd=OK mpu=OK sd=OK lora=OK gps_chars=<growing number> ...`
   - `lcd=MISSING`: check SDA/SCL, try address 0x3F.
   - `sd=MISSING`: card formatted FAT32? CS on GPIO 13? VCC on 5 V?
   - `lora=MISSING`: 3.3 V, NSS on GPIO 5, MISO/MOSI not swapped.
   - `gps_chars=0`: GPS TX must go to GPIO 16.
4. **First data.** Type `s` every few seconds. `wifi_probes` and `ble_adv` should grow. Turn your phone's Wi-Fi off and on to make it send probes.
5. **Cut the box.** Lid: LCD window, button, buzzer, LED. Wall: antenna hole near the LoRa corner, USB slot next to the ESP32 USB end.
6. **Mount (see the picture):**
   1. power bank at the bottom with velcro,
   2. breadboard on top of it (ESP32 USB end towards the slot),
   3. GPS module high, ceramic patch facing up, nothing metal above it,
   4. LoRa module near the wall, antenna outside the box,
   5. MPU-6050 flat and fixed (tape or a screw),
   6. LCD, button, buzzer and LED fixed in the lid with longer jumpers.
7. **Final check.** Close the box, power from the power bank, run `x` again through USB or read the LCD.

## Command post

![Command post](images/assembly_command_post.png)

Stays on a table: ESP32 + LoRa on a breadboard, the 1 kΩ / 2 kΩ divider, the Uno with its LCD, both boards on USB.
