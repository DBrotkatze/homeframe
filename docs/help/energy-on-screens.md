# Energy on the screens

What your house uses right now, and today against a normal day. Solar and the home battery, if you have them. A nudge when it's a good time to run the dishwasher or laundry, and a line when the car is done charging. All of it comes from Home Assistant's energy data.

It is off until you turn it on. An update never turns it on. It is a beta feature: built and tested, but not yet run in a real house for long.

## Do you need it?

Only if Home Assistant knows about your electricity. You need Home Assistant's energy dashboard with your grid set up. Solar, a battery, a tariff sensor and a car are all optional: each line shows only where your house has the thing it talks about.

## Set it up

1. In Home Assistant, set up the energy dashboard: **Settings → Dashboards → Energy**. Add your grid consumption and, if you have them, solar, a battery and what goes back to the grid. [Home Assistant energy docs](https://www.home-assistant.io/docs/energy/).
   For the power right now, give the grid, the solar and the battery their power sensors there too (newer Home Assistant releases ask for them next to each source).
2. In the Homeframe admin, open **Household**, then **Energy**.
3. Tick **Show energy on the screens**.
4. Check **Sensors**. Homeframe reads Home Assistant's energy settings and lists the sensor it found for each line. To use another one, pick it under that line. Clear the pick to go back to the one found.
5. Choose **Save**. The page shows what the screens say now.

To see it on a wall, add the **Energy** tile to a room's board (Rooms → the room → **Tiles & scenes** → **+ Energy**). See [Energy use](energy.md).

## What the screens show

- **The Energy tile** shows what the house uses now ("1.2 kW"). It lights up when it's a good time to run the machines or the car is done charging. Without a power sensor it shows today's use, as before.
- **The tile's card** (tap the tile) adds solar making now, what goes to the grid, the home battery's charge, today against a normal day ("Today 9.2 kWh so far, 12% more than usual"), and today's and this week's use and cost.
- **A line on the wall's glance** while it holds: "Good time to run the dishwasher or laundry: the sun is covering it", or "…: power is cheap now", and "The car is done charging".
- **The morning brief** adds yesterday: "Yesterday 18 kWh, about normal · solar made 12 kWh".
- **On a TV**, a line on the info card for a TV whose editor ticked **Energy** under **Info panel** (Screens → the TV → Home screen). It says the most timely thing: the car done charging, then a good time to run the machines, then a day well over normal. It is off on TVs until you tick it.

Nothing shows when it is not known: a sensor that does not answer, or not enough history to say what normal is.

## How Homeframe works it out

- **Using now** is the grid plus the solar plus the battery, from the power sensors in Home Assistant's energy settings. It shows only when every one of them answers. Or pick a sensor for **What the house uses now** to read it directly.
- **Normal** is the same hours of the last seven days, from Home Assistant's long-term statistics. It needs at least three earlier days and two hours of today. "About normal" is within 15%. "Used" counts what came from the grid and the solar, less what went back to the grid, and the battery's in and out, the way Home Assistant's energy dashboard does.
- **The home battery's charge** is the battery sensor on the same device as the battery in the energy settings. Pick one by hand if yours is elsewhere.
- **A good time to run the dishwasher or laundry**:
  - Solar: when the house sends at least 1,000 W to the grid, or the solar makes that much more than the house uses. Change the amount under **Solar to spare**.
  - Cheap power: from the price sensor in the energy settings, or one you pick. Set **Cheap at or under** to your own price. Left empty, Homeframe goes by the tariff's own price level (Tibber, for example) or, when the sensor lists today's prices (Nord Pool, for example), the cheapest quarter of them.
- **The car is done charging** comes from your car's or charger's integration: when its charging state says complete, or (an on/off charging sensor) it stopped charging while plugged in at 80% or more. The line goes when the car is unplugged, or 12 hours after it finished. With more than one car, pick the one under **Car or charger charging state**.

## Common problems

- **"Home Assistant's energy dashboard has no grid yet"**: set the grid up in Home Assistant's energy dashboard, or pick sensors by hand.
- **No "Using now"**: the energy settings have no power sensors. Add them in Home Assistant's energy settings, or pick **What the house uses now** (or **The grid now**) here.
- **No "against a normal day"**: Home Assistant needs a few days of statistics first, and the comparison starts two hours into the day.
- **The good-time line never shows**: you may have no export sensor or price sensor. Check **Sensors**, or lower **Solar to spare**.
- **The car line never shows**: pick your charger's status sensor under **Car or charger charging state**.
- Something looks wrong? Tell us on GitHub which integration your sensors come from.
