# Air quality, pollen and UV

Homeframe can tell the house when the air is bad, the pollen is high or the sun is strong. It says so with one calm line on the wall screens, under the weather, and only when it matters. On a good day you see nothing at all.

Every reading comes from your own Home Assistant. Homeframe asks no outside service and needs no key of its own.

It is off until you turn it on. An update never turns it on.

## What you need

At least one of these in Home Assistant:

- **Air outside**: [AirNow](https://www.home-assistant.io/integrations/airnow/) (United States, free key from AirNow), [World Air Quality Index](https://www.home-assistant.io/integrations/waqi/), Google Air Quality, [AirVisual](https://www.home-assistant.io/integrations/airvisual/), or a [PurpleAir](https://www.home-assistant.io/integrations/purpleair/) sensor near you.
- **Pollen**: Google Pollen Levels (a community integration, from HACS), [Tomorrow.io](https://www.home-assistant.io/integrations/tomorrowio/) or [Pollen.com](https://www.home-assistant.io/integrations/iqvia/) (United States).
- **UV**: [OpenUV](https://www.home-assistant.io/integrations/openuv/), or a weather service in Home Assistant that gives a UV index (OpenWeatherMap, Pirate Weather and others do; Met.no does not).
- **Air in a room**: any PM2.5 sensor (an IKEA Vindstyrka, an Airthings, an ESPHome sensor) or a CO2 sensor.

## Turn it on

1. In the admin, open **Settings**, then **Calendars & weather**, and find **Air, pollen and UV**.
2. Tick **Show air, pollen and UV on the screens**.
3. Check the list under **Sensors**: it shows what Homeframe found, each with its reading now.
4. Choose **Save**.

You can also turn it on under **Features** (**Air quality, pollen and UV**).

## How Homeframe finds your sensors

- A sensor whose kind (device class) is **Air quality index** or **PM2.5** is air.
- A sensor whose kind is **Carbon dioxide** is the CO2 in a room.
- A sensor with "pollen" in its name is pollen. Tree, grass or weed in its name says which.
- A sensor with "uv_index" in its ID is UV. OpenUV's **Max UV index** is the day's highest, said in the morning brief.
- Your weather entity's UV index, when its service gives one.

An air sensor in a Home Assistant area is that room's air. One in no area, or in an area named for the outdoors (porch, patio, garden, yard, balcony), is the air outside. So is anything from an integration that only measures outside, like AirNow or PurpleAir.

If Homeframe got one wrong, pick another choice under **Read it as**: **Air outside**, **Air in its room**, or **Leave it out**. To add a sensor it did not find, pick it under **Add a sensor** and choose **Add**, then **Save**.

## What the screens say, and when

The line shows on the wall screen's glance, under the weather. A big screen shows up to two lines, a small one shows one, the most pressing first.

| What | Said from (you can change it) | For example |
|---|---|---|
| Air outside | US AQI 101, Unhealthy for sensitive groups | "Air unhealthy, keep windows shut · AQI 162" |
| Air in a room | US AQI 101 | "Kitchen: air poor · AQI 120" |
| A stuffy room | CO2 1,000 ppm | "Bedroom: stuffy, open a window" |
| Pollen | High | "Grass pollen high today" |
| UV | 6, High | "UV high (7), wear sunscreen" |

- The air uses the US Air Quality Index (AirNow's scale, 0 to 500). A PM2.5 sensor's reading is turned into the index with the EPA's own table.
- UV uses the World Health Organization's UV index: 3 to 5 moderate, 6 and 7 high, 8 to 10 very high, 11 and up extreme. It is said only while the sun is up.
- Pollen uses six steps, none to very high. Google's pollen index (0 to 5), Tomorrow.io's words and Pollen.com's 0 to 12 index all fit them.
- A stuffy room is not told to open a window while the air outside is bad.

To change when a line starts, pick another level under **When the screens say it** and choose **Save**. If someone in the house has asthma, starting the air line at **Moderate** is a good choice.

## In the morning brief

In the morning the wall's brief also says the day's pollen and the day's highest UV, so "UV high, wear sunscreen" shows at breakfast and not only at noon. The rooms are left out of the brief, since they change by the hour. Untick **Also in the morning brief, for the day** to leave it out.

## The alert

Tick **Alert when the air turns bad** to also put an alert on the wall screens and TVs. It comes once when the air outside or in a room reaches the level you pick (Unhealthy, AQI 151, to start with):

- Outside: "The air outside is unhealthy. Close the windows and keep them shut for now."
- In a room: "Kitchen: the air is poor." It says to open a window, or, when the air outside is bad too, to keep them shut and run an air purifier.

It clears by itself when the air is better again. If you dismiss it, it does not come back until the air has been better first. The alert is off until you tick it.

## Turn it off

Untick **Show air, pollen and UV on the screens** and choose **Save**, or turn it off under **Features**. Your sensors and levels are kept for when you turn it back on.

## What it does not do yet

- The TVs, e-ink displays and phones don't show the line yet.
- Humidity is not read.
- The spoken morning brief does not say it.
