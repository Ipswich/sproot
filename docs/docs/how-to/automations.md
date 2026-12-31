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
  - `Level` compares what the output is set to. For an output that measures power, `Power` compares the watts it's drawing. See [Conditions on Power](#conditions-on-power).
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

#### Conditions on Power

If an output [measures power](/how-to/outputs#viewing-power-usage), an Output condition can compare the watts it's drawing. `Level` is what Sproot has set the output to, so the two together tell you when something is wrong. To find out that a pump is on but isn't running, add these to `All Of`, with a [notification](/how-to/notifications) as the action:

- An Output condition: the pump's `Level` is greater than 0%
- An Output condition: the pump's `Power` is less than 5 W, with a hold time of 2 minutes

A few things to know:

- **Leave some room.** Meters can show a small reading for something that's idle, so compare with a few watts instead of 0. A hold time of 2 minutes or more ignores the short peak when a motor starts.
- **Switching starts over.** After an output turns on or off, the condition evaluates to false until the next reading, and the hold time starts over.
- **Missing readings** work the same as for [a sensor](#when-a-sensor-stops-giving-readings): the last reading counts for 5 minutes, and then the condition evaluates to false.
- **Groups** use the combined power of their outputs. Outputs without a meter aren't counted, which the `Partial` badge tells you. If a metered output in the group stops reporting, the whole group counts as missing.
- **Some things pause by themselves.** A heater with its own thermostat draws nothing in between. Set the hold time longer than its usual pause.

The editor warns you when an automation has a power condition and an action on the same output, because the action changes the reading it depends on. Turning an output off for drawing too much doesn't keep it off: its power drops, the condition evaluates to false, and any other automation can turn it on again. Turning it on because it draws power can keep it on after everything else has let go of it.

:::warning

Don't use a power condition as protection against overload or fire. Readings can be minutes old, and an action can lose a [conflict](#conflicts). Use a fuse or breaker for that, and a notification to tell you about it.

:::

### Actions

You can add or remove actions by expanding the `Actions` accordion to reveal your actions and the `Show Action Builder` button. To remove an action, simply click the `Trashcan` icon next to the action you wish to delete. To change an action, click its `Edit` icon. To add an action, click the `Show Action Builder` button, fill in the action, and click `Save Action`. Currently, there are two types of actions:

- Output Actions, used to trigger output changes
  - Selecting this action type will reveal a list of outputs to choose from.
  - `Fixed` sets one level: the slider for an output that supports PWM, or on and off for one that doesn't.
  - `Daily` changes the level over the day. See [Daily Curves](#daily-curves).
  - `Cycle` goes through the same levels again and again. See [Cycles](#cycles).
  - `Solar` follows how strongly the sun shines. See [Following the Sun](#following-the-sun).
  - `Sensor` follows the readings of a sensor, for an output that supports PWM. See [Following a Sensor](#following-a-sensor).
  - Output actions also utilize "precedence".
    - Precedence has three levels, `Normal`, `High`, and `Emergency`. The action with the highest precedence will take effect.
    - When two output actions with the same precedence give an output conflicting instructions, neither action will take effect, and the output [keeps its current value](#conflicts). Agreeing instructions will take effect.
- Notification Actions, used to send alerts
  - Selecting this action type will reveal the notification options so you can configure the alert that should be sent when the automation is triggered. Notifications appear in the app, and can also be sent to your phone, a chat, email or SMS. See [Notifications](/how-to/notifications) for the details.

#### Condition or Action?

Conditions decide **when** an automation applies. Actions decide **what the output does** in the meantime. A few of them look alike, so here's how to choose:

| You want                                     | Use                                                       |
| -------------------------------------------- | --------------------------------------------------------- |
| A pump on for 5 minutes every hour           | A Time condition set to `Periodic`, with a `Fixed` action |
| A fan that swings between 40% and 80%        | An action set to `Cycle`                                  |
| A light on from 6:00 to 20:00                | A Time condition set to `Between`, with a `Fixed` action  |
| A light that brightens and dims over the day | An action set to `Daily` or `Solar`                       |
| A heater on below 18°C                       | A Sensor condition, with a `Fixed` action                 |
| A fan that speeds up as it gets warmer       | An action set to `Sensor`                                 |

If the output only switches on and off, use a condition. If its level changes while it's on, use the action. The editor lets you know when a curve only switches the output.

Two things to know when several automations share an output:

- **0% still counts.** While its conditions are met, an action at 0% holds the output off. With a higher [precedence](#actions), it wins over an action that asks for 50%. If you want another automation to take over, use a condition instead.
- **Changing levels rarely agree.** Two active automations with the same precedence have to ask for the same level, or the output [keeps its current value](#conflicts). When one of them follows a curve, give them different precedences.

#### Daily Curves

A daily curve moves an output gradually through the day instead of jumping between fixed levels. You could ramp a grow light up to 60% at noon and back down by evening, or keep a circulation fan at 20% overnight and bring it up to 50% for the afternoon.

A curve is a list of points. Each one has a time, a level, and how to get to the next point:

| Transition | What happens                                      |
| ---------- | ------------------------------------------------- |
| Step       | Stays at this level until the next point.         |
| Linear     | Moves in a straight line.                         |
| Wave       | Eases away from this level and into the next one. |
| Fast start | Moves quickly at first, then levels off.          |
| Slow start | Moves slowly at first, then speeds up.            |

`Half sine`, `Up and down` and `Soft on and off` fill in clock times for you, so you can adjust them from there. Half sine is close to how sunlight rises and falls. The preview shows the whole day and what the output would be doing right now.

A point can also follow the sun or moon instead of the clock, so the curve shifts with the seasons by itself. Click the sun icon in a point's `At` field, pick an event like `Sunrise` or `Solar Noon`, and add an offset in minutes if you want it earlier or later. `Sunrise to sunset` fills in a whole day of them. You'll need to set your [latitude and longitude](/how-to/application-settings#solar-and-lunar-timing) first.

Under each of these points you'll see when it falls today. If an event doesn't happen on a given day, like sunset during a polar summer, that point is left out for the day. If that leaves fewer than two points, the curve is at 0%.

Turn on `Output limits` to limit the output's level with a `Minimum value` and `Maximum value`, for example for a light that's too bright above 60% or flickers below 10%. The limits belong to this action, so another automation can still use the full range. Manual control ignores them.

- `Scale output to min/max values` decides what the limits do. With it off, only levels outside them change, so a curve that peaks at 100% stays flat at 60% around noon. With it on, the whole curve is squeezed in, keeping its shape.
- `Below minimum value` decides what happens when the curve goes under it. `Hold minimum, off at 0%` uses the minimum until the curve reaches 0%. `Off` switches the output off instead. `Hold minimum` never lets it switch off.

An output that doesn't support PWM has a single setting instead, `Turn on when the curve reaches`, right under the chart. It's off below that level. The chart shows the curve, a line at that level, and when the output is on.

A few things to know:

- **The curve only sets the level.** The automation's conditions still decide when it applies, and the output turns off when they aren't met. To follow a curve all day, add a Time condition set to `Always`.
- **It carries on past midnight.** The last point of the day leads to the first point of the next. Choose `Step` on the last point if you want it to stay put overnight.
- **The output's [automation timeout](/how-to/outputs#automation-timeout) still applies.** With a 10 minute timeout, the output moves at most once every 10 minutes, straight to wherever the curve is by then. The preview shows those steps.
- **In a group, the action's settings apply to every output.** With a dimmable group, members that don't support PWM are on whenever the level is above 0%, and off at 0%.
- **Times are the server's local time**, from the `TZ` setting in your compose file.

#### Cycles

A cycle goes through its points again and again, for example to make waves in a tank or to vary a fan. Pick `Cycle`, then set how often it repeats, from 10 seconds to 24 hours. These shapes give you a start:

- `Wave` rises and falls smoothly.
- `Triangle` rises and falls evenly.
- `Square` switches between a high and a low level.
- `Sawtooth` rises evenly, then drops back at once.

The points work the same way as in a daily curve, except that `At` is the time since the start of the cycle. For a fan that runs hard for 2 minutes out of every 10, set `Repeats every` to 10 minutes, with one point at 0 min and 80%, another at 2 min and 20%, and `Step` for both. If you change how often it repeats, the points move along so the shape stays the same.

- **Cycles don't start when the automation does.** They're counted from midnight, so if the length fits evenly into a day, like 10 minutes or 6 hours, a new cycle starts at midnight every day. Other lengths carry on past midnight without a break. Outputs with the same length stay in step.
- **Mind the output's [automation timeout](/how-to/outputs#automation-timeout).** With a 1 minute timeout and a 2 minute cycle, the output only changes a couple of times per cycle. The editor warns you when the cycle is too short for the timeout.
- **Charts won't show short cycles well.** Sproot saves output history once a minute.

#### Following the Sun

Pick `Solar` to have an output follow the sun itself. It rises, peaks and sets like the real one, and the days get longer and shorter over the year. There are no points to fill in, just a few choices:

- `Latitude` is the part of the world whose sun you want. Use your own, or enter any latitude. South is negative, and has its summer in December.
- `Seasonal brightness` decides how strong the output gets. With it on, winter days are weaker as well as shorter. With it off, every day reaches 100%, and only its length changes.
- `Fixed date` always stays at the same date. With it off, the sun follows the calendar. June 21 at a northern latitude gives you an endless summer.
- `Fixed solar apex` sets the time the sun peaks. With it off, the sun peaks at solar noon like the one outside, which needs your [latitude and longitude](/how-to/application-settings#solar-and-lunar-timing). With it on, you can center the whole day on any time, even midnight, if you want your lights on at night.

Use `Output limits` to fit it to your light: `Scale output to min/max values` with a maximum of 60% keeps the shape and peaks at 60%.

This is the sun on a clear day. Add [random dips](#random-variation) if you'd like some clouds.

#### Following a Sensor

Pick `Sensor` to have an output follow a reading, for example a fan that speeds up as it gets warmer. Choose the sensor and what it measures, then set the level at two or more readings. With 0% at 75°F and 100% at 85°F, the fan runs at 50% at 80°F. Below the first point and above the last one the level stays the same.

For a heater, turn that around: put the high level at the low reading. The chart shows the level at each reading, and where the sensor is now.

`Sensor` is only there for outputs that support PWM. To switch an output on and off with a sensor, use a Sensor condition and a `Fixed` action.

If the sensor stops giving readings, the output follows the last one for 5 minutes. After that it turns off until the sensor is back.

#### Random Variation

Real light and wind aren't perfectly steady. You can add two kinds of random change to any curve, or to a fixed level on an output that supports PWM:

- `Random drift` means the level is rarely steady. It keeps wandering a little up and down. `Drift by` sets how far it can go, and `Drift update interval` sets the pace: it picks a new random value that often, and spends that whole time drifting there. Try 10% every 30 minutes for a light, or every few minutes for a fan that should feel like a breeze.
- `Random dips or boosts` leave the level alone most of the time. Now and then it drops or rises for a few minutes, then comes back. Use `Dips` for clouds passing over a light, and `Boosts` for gusts from a fan.

For dips and boosts, `Dip window` or `Boost window` sets how often they happen, and each one comes at a random moment in that time. `Dip limit` or `Boost limit` is a share of the current level, and each one reaches at least half of it. A 60% dip takes a light at 80% down to somewhere between 32% and 56%.

You can use both at once. The `Minimum value` and `Maximum value` still apply, and random changes never turn an output on or off by themselves: 0% stays at 0%, and anything above it stays above it. The exceptions are the settings that switch an output off below a level, `Turn on when the curve reaches` and `Off` under `Below minimum value`. There, the output switches whenever the changes cross that level.

The preview shows what will really happen today. Tomorrow will be different.

If the output has a long [automation timeout](/how-to/outputs#automation-timeout), it can miss short dips and boosts or hold them for longer. The editor warns you when that can happen.
