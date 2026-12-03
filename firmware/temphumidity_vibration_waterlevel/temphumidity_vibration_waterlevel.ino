#include "DHT.h"

#define DHTPIN 4
#define DHTTYPE DHT11
#define VIBRATION_PIN 27
#define WATER_PIN 34

DHT dht(DHTPIN, DHTTYPE);

void setup() {
  Serial.begin(115200);
  dht.begin();
  pinMode(VIBRATION_PIN, INPUT);
  // Analog pins like D34 don't need pinMode()
  Serial.println("Phase 1 complete – all three sensors running!");
}

void loop() {
  delay(2000);

  // 1. Temperature & Humidity
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  if (isnan(humidity) || isnan(temperature)) {
    Serial.print("DHT fail  |  ");
  } else {
    Serial.print("T:");
    Serial.print(temperature, 1);    // Shows 1 decimal place
    Serial.print("C  H:");
    Serial.print(humidity, 0);       // Shows whole numbers
    Serial.print("%  |  ");
  }

  // 2. Vibration
  int vib = digitalRead(VIBRATION_PIN);
  Serial.print(vib == LOW ? "VIB:YES  |  " : "VIB:no   |  ");

  // 3. Water Level (Prints a number from 0 = dry to 4095 = submerged)
  int waterRaw = analogRead(WATER_PIN);
  Serial.print("Water raw: ");
  Serial.println(waterRaw);
}
