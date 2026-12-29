# Chores made by sensors

Your sensors can make chores by themselves when something needs doing, and take them away again once it's done:

- The fern's soil is dry: "Water the fern".
- The litter box has been used eight times, or its drawer is full: "Clean the litter box".
- The water filter's life is under 10%: "Change the filter".
- The dishwasher says it's clean: "Empty the dishwasher".

A chore made this way is like any other chore. It goes to a person, takes turns, or is up for grabs, and it's worth points. The difference is that it **clears itself**: when the sensor is back to normal (the plant was watered, the drawer emptied), the chore leaves the chart with no points to anybody. Whoever did it can still tick it first to get the points.

It's off until you turn it on. An update never turns it on. It's beta: it hasn't yet run for weeks in a real house, so please report anything odd on GitHub.

## What you need

Home Assistant, and a sensor for the thing that needs doing, such as:

- **Plants**: a soil moisture sensor, such as a Xiaomi Mi Flora, an Ecowitt soil sensor or an ESPHome capacitive sensor (device class **Moisture**, in %).
- **Litter boxes**: a Litter-Robot, PetSafe or Petkit box, or any counter you keep (an `input_number` or a `counter` helper an automation adds to).
- **Filters**: an air purifier, water filter, fridge or vacuum that reports its filter's life left, as a sensor or as an attribute such as `filter_life`.
- **The dishwasher**: a status sensor that says `clean`, `finished` or `done`, such as Home Connect (Bosch, Siemens), SmartThings (Samsung) or LG ThinQ.

## Turn it on

1. In the admin, open **Household**, then **Chores**, and find **Chores made by sensors**.
2. Tick **Let sensors make chores**. Adding your first rule turns it on too.

You can also turn it on under **Features** (**Chores made by sensors**). Turning it off hides the chores it made, and Homeframe stops reading those sensors.

## Use a preset

Under **Found in your house**, Homeframe lists the sensors it recognizes: plant moisture sensors by their device class, litter boxes and filters by their names and units, and dishwashers by their name and the states that mean "finished". Each comes with a sensible rule:

| Preset | Makes the chore when | Back to normal when |
| --- | --- | --- |
| Plant | moisture is below 20% | moisture is above 25% |
| Litter box | the count is above 8, or the drawer is over 80% full | the count is under 8 (it was emptied and reset), or the drawer is under 70% |
| Filter | its life is below 10% (or 7 days) | its life is above 15%, or above 7 days (the filter was changed) |
| Dishwasher | its status is `clean` (or what it says when finished) | its status is anything else (the door was opened) |

A preset's chore is named after the plant's own device in Home Assistant ("Water the Fern"), or its room when the sensor has no device ("Water the Kitchen plant"), in the admin's language.

Choose **Use this** to fill in a rule. Change anything you like, such as the chore's name, who it's for and its points, and choose **Add**.

## Write a rule

Choose **Add a rule** for any other sensor:

- **Sensor**: any sensor, binary sensor, number or select helper, or counter.
- **Attribute** (optional): read one of the sensor's attributes instead of its state, such as `filter_life`.
- **When it is**: **Below**, **Above** or **Equal to** a number, or **One of these states** (type them with commas, such as `full, drawer full`). Upper and lower case don't matter.
- **Back to normal past it by**: for below and above. A plant made dry below 20 with 5 here counts as watered only above 25. This keeps a reading that wobbles around the number from making the chore and clearing it over and over.
- **It must say so for**: how long the sensor must say the chore is needed before it's made, and how long it must be back to normal before the chore clears. 10 minutes is the default. A sensor that dips for a moment does nothing.
- **Chore**, **For**, **Points**: like any chore. **Up for grabs** puts it on everybody's chart, and whoever does it gets the points.
- **Takes turns**: tick two or more people and the chore goes round them, as any chore can. Each chore the sensor makes is for whoever's turn it is. **Moves on** says when the turn passes: when it's done (ticked, or cleared by the sensor), each day or each week.
- **Due after**: how long they have once it's made. A chore that would fall due after 9:00 PM is due at 8:00 the next morning.

## How the chores come and go

- **Made once.** While the sensor says it's needed, there's one chore. Once it's made, no new one comes until the sensor has been back to normal for the hold time, even if somebody ticks it while the sensor still says otherwise (the soil takes a while to read wet).
- **Cleared by the sensor.** When the sensor is back to normal for the hold time, an open chore leaves the chart. Nobody gets its points and nothing counts as missed. The chore's **History** shows it as **Cleared by the sensor, no points**. For a chore that takes turns and moves on when done, the next one is the next person's.
- **Already true.** A sensor that already says so when you add the rule (the plant is dry now) makes its chore once the hold time has passed.
- **No answer.** A sensor that is `unavailable` or `unknown` changes nothing. The chore stays as it was until the sensor answers again.
- **Late, not missed.** Like other sensor chores, an open one is marked late after its due time and is never counted as missed, so it doesn't break a streak.

The table under **Chores made by sensors** shows each rule with what its sensor says now: **Normal**, **Needs doing**, **Chore made**, or **No reading**. While the feature is off it says **Off**, and still shows the sensor's reading: Homeframe reads it once when you open the page and doesn't keep following it.

## Not the same as "Made by a sensor"

A chore's own form also has **Made by → A sensor** ([Chores the house knows about](chores.md#a-sensor-creates-the-chore)). That one makes the chore when an entity *changes to* a state, and the chore stays until somebody ticks it. It's always available. Chores made by sensors are for conditions that last (dry soil, a worn filter) and clear themselves.

## In Home Assistant

Alongside the [chores events](chores.md#in-home-assistant), Homeframe fires:

| Event | When | Data |
| --- | --- | --- |
| `homeframe_chore_created` | A rule made its chore | `chore_id`, `chore`, `person`, `entity_id`, `due` |
| `homeframe_chore_cleared` | The sensor was back to normal and the chore cleared itself | `chore_id`, `chore`, `entity_id` |

Adding, changing or deleting a rule, and turning the feature on or off, are recorded in Activity.

## Common problems

- **My sensor isn't in Found in your house**: write the rule yourself under **Add a rule**. Homeframe only suggests sensors it recognizes by their device class, name and unit.
- **The chore keeps coming back**: raise **Back to normal past it by**, or make **It must say so for** longer.
- **The chore never appears**: check the table's **Now** column. **No reading** means the state or attribute isn't a number (for below, above and equal to) or the sensor isn't answering. For a state rule, copy the exact state from Home Assistant.
- **The chore doesn't clear**: the sensor hasn't been back to normal past the margin for the hold time yet. A litter box counter needs resetting by your own automation, or by the box itself, before the chore clears.
