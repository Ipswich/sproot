---
sidebar_position: 4
title: Automations
---

# Automations

What is an environmental management platform if it can't automatically manage the environment? Sproot leverages its data to automatically trigger events when criteria are met. These criteria can also be combined to create more powerful and precise automations.

Sproot automations are the magic that make the platform more than just a monitoring or switching station. However, before we jump into how to create automations and conditions, it's probably best to start with a high level overview of how the automations and conditions work together.

## High-level model

An automation is evaluated in three different layers:

1. Conditions - Individual checks against data (sensor values, time ranges, output states, etc.)
2. Condition Groups - Logical groupings of conditions (All Of/Any Of/One Of)
3. Automation Evaluation - How the groups are combined to decide if the automation matches

If the automation evaluates to true, its events are triggered. It's effectively a logical expression builder, balancing completeness with readability.

### Conditions

Simply put, a condition is a single statement about the environment that evaluates to true or false.
Examples:

- Temperature is greater than or equal to 75°F
- Soil moisture is below 30%
- Time is between 8:00am and 4:00pm
- Day of the week is Tuesday

Each condition is evaluated independently and produces either true or false. Simple, but powerful when combined to create more complex expressions.

### Condition Groups

Conditions belong to group which define how the conditions inside are combined.

#### All Of

All conditions in the group must be true. This is equivalent to logical `AND`.

For example, two conditions:

- Temperature greater than 80°F
- Time is between 2:00pm and 4:00pm

The group evaluates to true _only if both conditions are true_.

#### Any Of

One or more condition in the group must be true. This is equivalent to logical `OR`.

For example, two conditions:

- Temperature greater than 80°F
- Relative Humidity greater than 90%

The group evaluates to true _if either condition is true_.

#### One Of

Exactly one condition in the group must be true. This is equalivalent to logical `XOR`.

For example, two conditions:

- Relative Humidity is greater than 90%
- Time is between 8:00am and 4:00pm

The group evaluates to true _only if one - and only one - condition is true_.

### Automation Evaluation

An automation is comprised of each group, but the final step is how those groups are evaluated together. The automation itself has two modes:

#### Match All Groups

Every group must evaluate to true in order for the automation to evaluate as true. This is equivalent to logical `AND` between groups.

#### Match Any Group

One or more group must evaluate to true for the automation to evaluate as true. This is equivalent to logical `OR` between groups

### Events

Ultimately, when an automation evaluates to true, it triggers its events. Typically, this will be something like "Set lights to 60%" or "Turn on water valve 1."

#### When an Output Turns Off

An output in `Automatic` is only on while an automation asks for it. Once none of its automations evaluate to true, Sproot turns it off, so you don't need a second automation to do that.

#### Conflicts

Two automations can ask the same output for different values at the same time. If one of the actions has a higher [precedence](#actions), it wins. If they have the same precedence, Sproot does neither, and the output keeps the value it already has: if it was on, it stays on. The automations involved show as `Conflict` in the list. As such, it's generally recommended to either limit an output event to a single automation, or pay extra attention to ensure that your conditions will not allow this to happen.

## Connecting the Pieces (examples)

These are all some mostly contrived examples. They're there to serve as some thought fuel to hopefully be a launching point for how you might creatively leverage the system.

#### Example 1

Say you want to make sure your greenhouse stays warm enough at night. A simple, precise automation might look like this:

- `Match Any Group` or `Match All Groups` (doesn't matter - only one group is populated)
- All Of
  - A Time condition that triggers between 6:00pm and 6:00am
  - A Sensor condition for a thermometer that triggers below 55°F
- Any Of
  - (empty)
- One Of
  - (empty)
- Events
  - Turn Heater On

#### Example 2

In another scenario, imagine a scenario when you need to protect your greenhouse from extreme summer heat. You could model a day time protection automation like this:

- `Match All Groups`
- All Of
  - Time is between 10:00am and 6:00pm
  - Month is May through September
- Any Of
  - Temperature is greater than 80°F
  - Humidity is greater than 85%
- One Of
  - (empty)
- Events
  - Open greenhouse vents
  - Turn on exhaust fans

#### Example 3

Finally, you might want to have a system that ensures that you're only ever powering your irrigation pump to a single zone at a time. You might model this as follows:

- `Match All Groups`
- All Of
  - Time is between 4:00am and 6:00am
- Any Of
  - (empty)
- One Of
  - Zone 1 valve is ON
  - Zone 2 valve is ON
  - Zone 3 valve is ON
- Events
  - Turn on water pump

## Adding a New Automation

<p style={{ textAlign: 'center' }}>
  <img src="/docs/img/Automations.png" alt="Automations" style={{ width: '30%', maxWidth: '100%', height: 'auto' }} />
  <img src="/docs/img/AutomationsEdit.png" alt="New Automation" style={{ width: '30%', maxWidth: '100%', height: 'auto' }} />
</p>
Navigate to `Automations` from the nav bar. Click the `Add Automation` button at the top, give your new automation a name, and click `Next`.

Each automation in the list shows its status:

| Status    | Meaning                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------- |
| Idle      | Its conditions aren't met right now.                                                               |
| Triggered | Its conditions are met.                                                                            |
| Conflict  | Its conditions are met, but it's in [conflict](#conflicts) with another automation over an output. |
| Disabled  | It's turned off, so its conditions aren't checked.                                                 |

Click an automation's name to look at it without changing anything, or its `Edit` icon to change it.

## Editing an Automation

Once you've got your automation, you'll need to add conditions on which it will trigger, and then actions that it will take when triggered. You can also update the name of your automation here by editing the text and clicking the `Save` icon at the end of the input.

- To turn an automation off without deleting it, switch `Active` to off.
- To remove it for good, click `Delete` at the bottom.

### Automation Evaluation

As explained [above](#automation-evaluation), you must decide whether your automation groups must all be required to evaluate to true, or if any of them can evaluate to true.

### Conditions

You can add or remove conditions by expanding the `Conditions` accordion to reveal your conditions and the `Show Condition Builder` button. To remove a condition, simply click the `Trashcan` icon next to the condition you wish to delete. An automation without any conditions never triggers.

To add a condition, click the `Show Condition Builder` button. This will reveal two drop downs:

- Condition Type
- Condition Group

The `Condition Type` drop down will give you the options for the variety of condition types that you can choose to define your logic with. These options include:

- Sensor
  - Evaluates to true when a sensor meets a certain threshold. Can also be set to be triggered only if that threshold has been met for a number of minutes.
  - Evaluates to false when the sensor [stops giving readings](#when-a-sensor-stops-giving-readings).
- Output
  - Evaluates to true when an output meets a certain threshold. Can also be set to be triggered only if that threshold has been met for a number of minutes.
- Weekday
  - Evaluates to true on the provided days of the week.
- Month
  - Evaluates to true during the provided months.
- Date Range
  - Evaluates to true between the start date and end date, every year.
- Time
  - Supports continuous intervals, and periodically across an interval. Also dynamic time points, like `Sunrise` or `Moonset`.
  - Can evaluate to true between the start time and end time.
  - Can evaluate to true always
  - Can evaluate to true during a provided minute.
  - Can evaluate to true for the first N number of minutes in an M minute long interval.
    - Configurable period anchor allows you to run this "always" or "between" with consistent behavior using a fixed date and time or a daily time.

The `Condition Group` drop down will let you select which [condition group](#condition-groups) this particular condition will be added to.

#### When a Sensor Stops Giving Readings

If a sensor fails or is disconnected, its conditions keep using its last reading for 5 minutes. After that they evaluate to false, whatever the threshold is, until the sensor gives a reading again. If a condition's threshold has to be met for a number of minutes, that wait starts over when the readings return.

A BME280 connected to an ESP32 is the exception: its conditions evaluate to false as soon as a reading fails, and the wait only starts over after 5 minutes without readings.

This means a heater that runs while the temperature is below 55°F [turns off](#when-an-output-turns-off) when its thermometer fails, and so does a fan that runs while the temperature is above 80°F. If something has to keep running without its sensor, don't let it depend on that sensor alone: for example, add a Time condition to `Any Of` next to the Sensor condition.

### Actions

You can add or remove actions by expanding the `Actions` accordion to reveal your actions and the `Show Action Builder` button. To remove an action, simply click the `Trashcan` icon next to the action you wish to delete. To change an action, click its `Edit` icon. To add an action, click the `Show Action Builder` button, fill in the action, and click `Save Action`. Currently, there are two types of actions:

- Output Actions, used to trigger output changes
  - Selecting this action type will reveal a list of outputs to choose from.
  - `Fixed` sets one level: the slider for an output that supports PWM, or on and off for one that doesn't.
  - `Daily` changes the level over the day. See [Daily Curves](#daily-curves).
  - `Repeating` runs through a curve again and again. See [Repeating Curves](#repeating-curves).
  - `Sun` follows how strongly the sun shines. See [Following the Sun](#following-the-sun).
  - `Sensor` follows the readings of a sensor. See [Following a Sensor](#following-a-sensor).
  - Output actions also utilize "precedence".
    - Precedence has three levels, `Normal`, `High`, and `Emergency`. The action with the highest precedence will take effect.
    - When two output actions with the same precedence give an output conflicting instructions, neither action will take effect, and the output [keeps its current value](#conflicts). Agreeing instructions will take effect.
- Notification Actions, used to send alerts
  - Selecting this action type will reveal the notification options so you can configure the alert that should be sent when the automation is triggered. Notifications appear in the app, and can also be sent to your phone, a chat, email or SMS. See [Notifications](/how-to/notifications) for the details.

#### Daily Curves

A daily curve moves an output gradually through the day instead of jumping between fixed levels. You could ramp a grow light up to 60% at noon and back down by evening, or keep a circulation fan at 20% overnight and bring it up to 50% for the afternoon.

A curve is a list of points. Each one has a time, a level, and how to get to the next point:

| Until the next point   | What happens                                      |
| ---------------------- | ------------------------------------------------- |
| Hold, then jump        | Stays at this level until the next point.         |
| Change evenly          | Moves in a straight line.                         |
| Start and end gently   | Eases away from this level and into the next one. |
| Start fast, end gently | Moves quickly at first, then levels off.          |
| Start gently, end fast | Moves slowly at first, then speeds up.            |

`Half sine`, `Up and down` and `Soft on and off` fill in clock times for you, so you can adjust them from there. Half sine is close to how sunlight rises and falls. The preview shows the whole day and what the output would be doing right now.

A point can also follow the sun or moon instead of the clock, so the curve shifts with the seasons by itself. Click the sun icon in a point's `At` field, pick an event like `Sunrise` or `Solar Noon`, and add an offset in minutes if you want it earlier or later. `Sunrise to sunset` fills in a whole day of them. You'll need to set your [latitude and longitude](/how-to/application-settings#solar-and-lunar-timing) first.

Under each of these points you'll see when it falls today. If an event doesn't happen on a given day, like sunset during a polar summer, that point is left out for the day. If that leaves fewer than two points, the curve is at 0%.

You can also limit the output's level with a `Minimum` and `Maximum`, for example for a light that's too bright above 60% or flickers below 10%. The limits belong to this action, so another automation can still use the full range. Manual control ignores them.

- `Fit the curve` decides what the limits do. `Cut off at the range` only changes levels outside it, so a curve that peaks at 100% stays flat at 60% around noon. `Scale to the range` squeezes the whole curve in, keeping its shape.
- `Below the minimum` decides what happens when the curve goes under it. `Minimum, but off at 0%` uses the minimum until the curve reaches 0%. `Turn off` switches the output off instead. `Minimum, even at 0%` never lets it switch off.

An output that doesn't support PWM has a single setting instead, `Turns on at`: it's on while the curve is at that level or above.

A few things to know:

- **The curve only sets the level.** The automation's conditions still decide when it applies, and the output turns off when they aren't met. To follow a curve all day, add a Time condition set to `Always`.
- **It carries on past midnight.** The last point of the day leads to the first point of the next. Choose `Hold, then jump` on the last point if you want it to stay put overnight.
- **The output's [automation timeout](/how-to/outputs#automation-timeout) still applies.** With a 10 minute timeout, the output moves at most once every 10 minutes, straight to wherever the curve is by then. The preview shows those steps.
- **In a group, the action's settings apply to every output.** With a dimmable group, members that don't support PWM are on whenever the level is above 0%, and off at 0%.
- **Times are the server's local time**, from the `TZ` setting in your compose file.

#### Repeating Curves

A repeating curve goes through its points again and again, for example to make waves in a tank or to pulse a fan. Pick `Repeating`, then set how often it repeats, from 10 seconds to 24 hours. `Wave` and `Pulse` fill in the points for you.

The points work the same way as in a daily curve, except that `At` is the time since the start of the cycle. For a fan that runs hard for 2 minutes out of every 10, set `Repeats every` to 10 minutes, with one point at 0 min and 80%, another at 2 min and 20%, and `Hold, then jump` for both. If you change how often it repeats, the points move along so the shape stays the same.

- **Cycles don't start when the automation does.** They're counted from midnight, so if the length fits evenly into a day, like 10 minutes or 6 hours, a new cycle starts at midnight every day. Other lengths carry on past midnight without a break. Outputs with the same length stay in step.
- **Mind the output's [automation timeout](/how-to/outputs#automation-timeout).** With a 1 minute timeout and a 2 minute cycle, the output only changes a couple of times per cycle. The editor warns you when the cycle is too short for the timeout.
- **Charts won't show short cycles well.** Sproot saves output history once a minute.

#### Following the Sun

Pick `Sun` to have an output follow the sun itself. It rises, peaks and sets like the real one, and the days get longer and shorter over the year. There are no points to fill in, just a few choices:

- `Latitude` is the part of the world whose sun you want. Use your own, pick one of the buttons, or enter any latitude. South is negative, and has its summer in December.
- `100% is` decides how strong the output gets. With `The highest sun of the year`, winter days are weaker as well as shorter. With `The highest sun of the day`, every day reaches 100%, and only its length changes. `A sun straight overhead` keeps the real difference between places, so 100% is only reached in the tropics.
- `Time of year` follows the calendar, or always stays at the same date. June 21 at a northern latitude gives you an endless summer.
- `Highest at` is when the sun peaks. `The real solar noon` matches the sun outside, and needs your [latitude and longitude](/how-to/application-settings#solar-and-lunar-timing). With `A set time` you can move the whole day, even to midnight if you want your lights on at night.

Use `Minimum` and `Maximum` to fit it to your light: `Scale to the range` with a maximum of 60% keeps the shape and peaks at 60%.

This is the sun on a clear day. Add [random events](#random-variation) if you'd like some clouds.

#### Following a Sensor

Pick `Sensor` to have an output follow a reading, for example a fan that speeds up as it gets warmer. Choose the sensor and what it measures, then set the level at two or more readings. With 0% at 75°F and 100% at 85°F, the fan runs at 50% at 80°F. Below the first point and above the last one the level stays the same.

`More when higher` and `More when lower` give you a straight line between your lowest and highest reading. Use `More when lower` for a heater. The chart shows the level at each reading, and where the sensor is now.

An output that doesn't support PWM turns on and off at the level you set in `Turns on at`. If the reading hovers around that point, the output's automation timeout keeps it from switching too often.

Sensors can fail, so decide what should happen then. When no reading arrives, the output follows the last one for 5 minutes. After that it goes to `Level without a reading`, exactly as you set it, until the sensor is back. The same happens if you delete the sensor. Pick a level that is safe for hours: usually off for a heater, and some airflow for a fan. An output with a long automation timeout can take that much longer to get there.

#### Random Variation

Real light and wind aren't perfectly steady. You can add two kinds of random change to any curve, or to a fixed level on an output that supports PWM:

- `Random drift` wanders slowly above and below the level. Try 10% every 30 minutes for a light, or a few minutes for a fan that should feel like a breeze.
- `Random events` change the level for a while, at a random moment in each period. `Lower, like clouds` with 60% every 60 minutes dims a light once an hour, by up to 60% of its level. `Higher, like gusts` does the opposite.

You can use both at once. The `Minimum` and `Maximum` still apply, and random changes never turn an output on or off by themselves: 0% stays at 0%, and anything above it stays above it. The exceptions are the settings that switch an output off below a level, `Turns on at` and `Turn off` under `Below the minimum`. There, the output switches whenever the changes cross that level.

The preview shows what will really happen today. Tomorrow will be different.

If the output has a long [automation timeout](/how-to/outputs#automation-timeout), it can miss short events or hold them for longer. The editor warns you when that can happen.
