# Internet time

Internet time gives each kid daily minutes online, like [TV time and console time](chores.md#tv-time-for-kids). Their devices count against it while they're online. When the time is up, at bedtime, or while chores come first, Homeframe pauses those devices at your router.

Homeframe doesn't talk to your router itself. It uses the router integration Home Assistant already has, such as UniFi Network or FRITZ!Box Tools. Nothing is installed on the kids' devices.

Internet time is a beta feature, off until you turn it on.

## Turn it on

1. Go to Household → Chores → **Screen time** → **Internet time**.
2. Tick **Turn on Internet time**.

You can also turn it on or off under **Features**. Turning it off lets every device it paused go again, and nothing is counted or paused until you turn it back on.

## Give a kid their devices

Under **From your router**, Homeframe lists the devices your router's integration knows, with the switch that blocks each one when the integration has one. Pick **Give … to a kid** next to a device, choose whose it is, and save. You can also **Add a device** yourself:

- **What says it's online**: the router's device tracker for it (it's "home" while the device is connected), or a data-rate sensor with the rate at which it counts as in use. Leave it empty and the device is paused but never counted.
- **How it is paused**: turn a switch off (UniFi Network, FRITZ!Box Tools), turn a switch on (a firewall rule that blocks the device), run a script of your own, or don't pause it and only count.
- **Router**: which integration blocks it. The note under the form says what that router can and can't do.

A phone or tablet that changes its private Wi-Fi address now and then slips out of its router entry. Set it to a fixed private address for your home network ("Fixed" on Android, "Fixed" or rotation off on iPhone and iPad).

## Internet minutes, bedtime and chores first

**Add internet time** for a kid and set:

- **Internet a day**, with a different amount on weekends if you like. It counts while any of their devices is online, once for all of them together: a kid on a tablet and a laptop at once uses one minute a minute.
- **Bedtime** and **Back on at**: from bedtime their devices are paused for the night, until the morning time you pick. Without **Back on at**, the new day's time opens at midnight.
- **Chores first**: until the chores and routines due so far today are done, their devices stay paused. A grown-up can let it start early from the chart, as with TV time.

A few minutes before the end (the same heads-up time as TV and console time), the kid's phone gets a note, if they have the Home Assistant app. At the end it gets one more, and a minute later the devices are paused. When the time opens again (a reward, a grown-up's minutes, the chores done, the morning), they're let go the same way.

Homeframe only lets go what it paused. A device you blocked yourself in your router's own app stays blocked. If someone turns a paused device's switch back on in the router's app, Homeframe pauses it again within a couple of minutes.

## Internet time as a chore reward

Edit a reward and set **Adds time** with **Internet** as the kind, such as "30 minutes online". Spending points on it adds those minutes for that day, and the devices are let go if the time had run out.

## Pause and resume

- **On the chore chart**: a kid's page has **Pause internet** (or **Resume internet** while paused). On a wall it asks for a grown-up's PIN; on a grown-up's own phone a tap does it. A kid's own phone doesn't show it. A pause stays until it's resumed.
- **By voice**: "pause Sam's internet", "pause the internet for Sam for an hour", "turn Sam's internet back on". Only a grown-up Homeframe recognizes can do it, as with [grants by voice](../PERMISSIONS.md#grants-by-voice). Copy the household actions sentences into Home Assistant first ([Homeframe integration](homeframe-integration.md)).

Resuming lifts the pause only. If their internet time is over for the day, it stays over; add minutes to open it again.

## What each router can block

| Router | What it can and can't do |
|---|---|
| UniFi Network | Blocks one device with its client switch. The switch is there once you add the device under the integration's options (**Clients to block**). Turning it off blocks the device everywhere on the network. Its RX and TX sensors, if you turn them on, show when it's really in use. |
| FRITZ!Box Tools | Blocks one device with its **Internet access** switch. The device stays on the home network (printers, casting) but has no internet. |
| OPNsense | Blocks with a firewall rule: make a rule that blocks the device (or an alias of a kid's devices) and pick its switch. On blocks. |
| AdGuard Home | Can't block one device on its own: its switches in Home Assistant are for the whole house. Use a script that blocks the device in AdGuard Home's client settings. |
| Pi-hole | Can't block one device on its own: its switch in Home Assistant turns blocking off for the whole house. Use a script that puts the device in a blocking group. |
| Another router or firewall | Any switch that blocks one device works, or a script of your own. Without one, the time is only counted. |

With any router: a phone on mobile data, a neighbor's Wi-Fi or a VPN isn't stopped. DNS blocking (AdGuard Home, Pi-hole) doesn't stop a device that uses its own DNS.

A script gets `blocked` (true to pause, false to let go), `device` and `person`, so one script can handle every device:

```yaml
script:
  kid_internet:
    fields:
      blocked: {}
      device: {}
      person: {}
    sequence:
      - action: "{{ 'switch.turn_on' if blocked else 'switch.turn_off' }}"
        target:
          entity_id: "switch.block_{{ device | replace('-', '_') }}"
```

## Good to know

- Homeframe never asks the router directly. Every pause is a Home Assistant action, recorded in Activity.
- A restart remembers what was paused, so it's let go when it should be, and nothing is paused twice.
- Internet time shares the screen-time ledger with TV and console time: the chart says "Internet · 25 min left", and "Counting now: Tablet" while a device counts.
