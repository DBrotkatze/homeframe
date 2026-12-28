# Packages

The screens can say how many packages come today, which ones were delivered, and when a package is left at the door. Everything comes from what Home Assistant already knows. Homeframe never asks for your carrier, store or email sign-in.

Packages is off until you turn it on under **Features**. Then open **Household → Packages**.

## Where the packages come from

Homeframe finds these in Home Assistant on its own:

- **Mail and Packages** (from [HACS](https://github.com/moralmunky/Home-Assistant-Mail-And-Packages)). It reads your email inside Home Assistant and counts each carrier's packages for today: USPS, UPS, FedEx, DHL, Amazon and others. This gives "2 packages today" and the names of what was delivered.
- **17TRACK** ([the 17TRACK integration](https://www.home-assistant.io/integrations/seventeentrack/)). It counts the packages on your 17TRACK account by status. It doesn't know which day a package comes, so the screens say what's "on the way", and say "delivered" when a package's status changes to delivered.
- **A camera that spots packages.** Frigate's integration makes a `binary_sensor.<camera>_package_occupancy` for each camera that tracks packages. UniFi Protect, Reolink and other cameras have their own package sensors. When one turns on, the screens say a package is at the door, and the door's camera is a tap away.

You can also pick any sensor by hand under **Pick a sensor**: a sensor whose number is the packages coming today, or the packages delivered today, or a binary sensor that's on while a package is at the door. A sensor you don't want read can be set aside with **Don't use**.

With none of these, Packages shows nothing, and the page says what to add.

## What the screens show

- **The wall's glance:** "2 packages today", "Delivered: UPS and Amazon", or "A package is at the door". On a small screen with room for one line, a package at the door goes first, after a severe weather alert.
- **The Packages tile:** "At the door" (lit up), "2 coming", "1 delivered", or "None today". Tap it to see the door's camera when a package is there. Add it to a board under **Rooms**, from the room's list of tiles. It's offered once Packages is on.
- **The TV:** on a TV whose **At home** card shows packages, the same line, in the TV's language, and on its morning screen. A TV set up with a packages counter from Home Assistant shows this line in its place whenever there's something to say.
- **The morning brief:** a **Packages today** part you can turn on under **Household → Morning brief**.

## Alerts

Each alert is off until you turn it on under **Household → Packages → Alerts**:

- **When a package is delivered:** a short alert on the walls and TVs, with the carrier's name.
- **When a camera sees a package at the door:** an alert with the camera, which stays until the package is gone.
- **Remind us to bring it in:** while a package is still at the door, a reminder at dusk (when Home Assistant's sun sets, or 6 PM without it), when it starts to rain (from your weather in Home Assistant), and after a while (2 hours unless you pick another). Each reminder comes once a visit.

Alerts don't go to phones yet. To get one on your phone, use a Home Assistant automation on the same sensor.

## Common problems

- **Nothing shows:** check that Packages is on under **Features**, and that **Household → Packages** lists a sensor. Mail and Packages and 17TRACK sensors are found by their names, so a renamed sensor may need to be picked by hand.
- **The count looks wrong:** Mail and Packages reads your email, and some carriers' emails don't say a package was delivered. Compare with the sensor in Home Assistant: Homeframe shows what it says.
- **"Delivered" from 17TRACK after a restart:** the first look after Homeframe starts is taken as the starting point, so packages delivered while it was off aren't announced.
