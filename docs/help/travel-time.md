# Travel time and leave-by

How long a drive takes now, on a commute tile, "leave by 8:10" in the morning brief, and "leave in 10 min" before any calendar event with a place.

## Do you need it?

Optional, for commuters, and for anyone who wants to be told when to leave for the dentist.

## What to install, and where

In Home Assistant: [Waze Travel Time](https://www.home-assistant.io/integrations/waze_travel_time/) (free, no API key) or [Google Maps Travel Time](https://www.home-assistant.io/integrations/google_travel_time/) (needs a Google API key). Make one sensor per route, from home to work. Then pick it on a commute tile, and under People → the person's brief.

## Leave-by for calendar events

Turn on **Leave-by for events** in the Features list. Before an event with a place on someone's calendar, the walls, that person's face in the top row, their own phone and the TV in their room say when to leave: a quiet line an hour ahead, first in the lines with the face marked from 15 minutes before, and "time to leave" at the time. Five minutes past it, it goes: a late start is not nagged. A chip put away on the TV stays away.

Who is told: the people the event's title names ("Alex: dentist"), with the calendar's owner when it is one person's; with nobody named, everyone whose calendar it is. Someone Home Assistant says is out is not told.

Home Assistant's calendar events don't say who is going, so a calendar the whole house shares (one that is nobody's own under People) needs a word on who it is for. In the admin, under Design → Look → **Shared calendars**, add the calendar and pick one:

- **Everyone in People**: everyone gets the leave-by, unless the title names someone.
- **The people chosen here**: those people, unless the title names someone.
- **Only the people named in the title**: "Alex: dentist" reaches Alex, "Picnic" reaches nobody.

A shared calendar that isn't added there gives nobody a leave-by. A wall shows it for the same people the morning brief would: the person it recognized, the people in its room, and anyone who shares their brief everywhere.

How long the drive is, the first that answers:

1. A commute of the person's (People → the person's brief → Commutes) whose place or words the event names.
2. Waze, asked from the house's home location (Home Assistant's Settings → System → General) to the event's place, with traffic now. This needs Waze Travel Time added to Home Assistant once, with any route: Homeframe uses its lookup service, which Home Assistant has from 2024.9. Only events in the next three hours are looked up, each place at most every ten minutes, and no more than 30 lookups an hour for the house.
3. The person's own travel-time sensor.

Places that are links or video calls are left out. Only the event's place and your home location go to Waze, through your own Home Assistant, and only while the feature is on.

## How Homeframe finds it

A sensor from either integration; for the lookup, the Waze Travel Time integration and its `waze_travel_time.get_travel_times` service.

## Common problems

- **"Not configured"** on the tile: pick the sensor.
- **No leave-by line**: the person's first event has no place, or their travel-time sensor is not picked.
- **No leave-by for an event**: the event has no place, is more than three hours away, is on a calendar that is nobody's own under People and not added under Design → Look → Shared calendars, or Waze could not find the place. Write the place the way a map would find it.
- **Leave times far off**: Home Assistant's home location is still the one it started with; set it under Settings → System → General.
