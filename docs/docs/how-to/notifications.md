---
sidebar_position: 5
title: Notifications
---

# Notifications

A notification is an [automation](/how-to/automations) action. When the automation's conditions are met, the notification shows up in Sproot's notification center, in the header. It can also be sent to your phone, a chat, email or SMS, so you hear about a cold snap or a dry bed without having Sproot open.

Messages that leave Sproot go through [Apprise](https://github.com/caronc/apprise), a small service that knows how to talk to dozens of notification services. Sproot hands each message to Apprise, and Apprise passes it on. You set up where messages go once, as **destinations**, and then pick destinations for each notification.

Everything here is set up from **Settings → Notifications** and from an automation's **Actions**.

## Turning on outbound delivery

The production `docker-compose.yaml` runs Apprise as the `apprise` service, next to Sproot, and points Sproot at it. With the standard install there is nothing to do: `docker compose up -d` starts it.

Sproot only talks to Apprise over the computer's own loopback address, and Apprise keeps nothing: Sproot sends the destination's address with every message.

If the Notifications page says **Outbound delivery is off**, the server has no Apprise address. Notifications still appear in the app; they are just not sent anywhere else. If it says **Apprise is not answering**, messages are kept and retried until Apprise is back, or until they are too old to be worth sending (see [notification settings](#notification-settings)).

### Running Apprise on another machine

If you already run Apprise elsewhere, for example on a home server, point Sproot at it and leave the bundled one off:

1. Next to `docker-compose.yaml`, create a `.env` file with the address of your Apprise API:

   ```
   APPRISE_URL=http://homelab.lan:8000
   ```

2. Next to it, create `docker-compose.override.yaml` so the bundled Apprise does not start:

   ```yaml
   services:
     apprise:
       scale: 0
   ```

3. Run `docker compose up -d`.

To turn outbound delivery off entirely, set `APPRISE_URL=` with nothing after it.

The Apprise API has no password of its own, and every message Sproot sends it includes the destination's address, which carries that service's credentials. Keep a remote Apprise on a network you trust, or put it behind a reverse proxy with HTTPS and use an `https://` address. Don't expose it to the internet.

## Destinations

A destination is one place messages can go: your Pushover account, an ntfy topic, a phone number, an email address. Add them under **Settings → Notifications → Add destination**.

Each destination has:

- **Name**: what you'll see when picking destinations, such as "Ben's phone".
- **Service**: pick the service and fill in its fields, and Sproot builds the address Apprise needs. Pick **Other (Apprise URL)** to paste an address for any service Apprise supports.
- **Minimum severity**: the quietest message it should get. Every notification has a severity: `info`, `success`, `warning` or `failure`, from quietest to loudest. A destination with a minimum of `warning` gets `warning` and `failure` messages and skips the rest. Use this to send everything to a chat but only failures to SMS.
- **Per hour, at most**: a limit on how many messages it gets in an hour. Past the limit, Sproot sends one "notification limit reached" message and records the rest without sending them, until the hour has passed. This keeps a flapping sensor from flooding your phone or running up an SMS bill.
- **Longest message**: messages longer than this are shortened. Leave it empty for the service's usual limit: 160 characters for SMS, 1024 for Pushover and 4000 for everything else.
- **Enabled**: turn a destination off without deleting it.

Once saved, press the paper plane next to a destination to send it a test message. If the test fails, the error says why, such as a wrong token or a service that refused the message.

Sproot never shows a destination's full address again after you save it, since it usually contains a password or token. The list shows only the service and the start of the address. To change the address, edit the destination and turn on **Replace**.

If a destination shows **Re-enter address**, Sproot can no longer read the address it stored. Addresses are encrypted with the server's `ENCRYPTION_KEY`, so this happens when that value changes. Nothing is sent to it until you edit the destination and enter the address again.

### Pushover

[Pushover](https://pushover.net/) is a phone and desktop app made for exactly this. It is a paid app after a free trial.

1. Install the Pushover app and sign in. Your **user key** is on the front page of pushover.net once you're logged in.
2. Create an application at [pushover.net/apps/build](https://pushover.net/apps/build). Name it "Sproot". Its **API token** is shown once it's created.
3. In Sproot, add a destination, pick **Pushover**, and fill in **User key** and **Application API token**.

### ntfy

[ntfy](https://ntfy.sh/) sends notifications to a phone app, for free, without an account. You subscribe to a **topic** in the app, and anything published to that topic shows up on your phone.

1. Install the ntfy app on your phone.
2. Choose a topic name that is hard to guess, such as `greenhouse-7f3k2`. On the public ntfy.sh server, anyone who knows a topic name can read and send to it, so don't use something like `greenhouse`.
3. Subscribe to the topic in the app.
4. In Sproot, add a destination, pick **ntfy** and enter the **Topic**.

If you run your own ntfy server, enter its address under **Server**. If your topic needs a login, enter an **Access token** from the ntfy web app.

### SMS with Twilio

[Twilio](https://www.twilio.com/) sends text messages. Twilio charges per message, so set a low **Per hour, at most** on SMS destinations.

1. Create a Twilio account and buy, or claim a trial, phone number that can send SMS.
2. From the Twilio console, copy the **Account SID** and **Auth token**.
3. In Sproot, add a destination, pick **Twilio SMS**, and fill in the account details, the Twilio number as **From number**, and your phone as **To number**. Write numbers with the country code, such as `+15551234567`.

A Twilio trial account can only text numbers you've verified in the Twilio console.

SMS messages are cut to 160 characters. Keep the message short, and put the most useful value first.

### Email

Any email account that lets other programs send through its SMTP server works.

1. Find your provider's SMTP server and port. Port `465` uses SSL; other ports, usually `587`, use STARTTLS.
2. In Sproot, add a destination, pick **Email (SMTP)**, and fill in the server, port, username, password, the address to send from, and the address to send to.

Many providers, Gmail among them, don't accept your normal password here. Create an app password in your account's security settings and use that instead.

### Other services

The **Service** list also has Gotify, Telegram, Discord and a JSON webhook. For anything else, look up the service in the [Apprise documentation](https://github.com/caronc/apprise/wiki), build its address, and pick **Other (Apprise URL)**.

## Adding a notification to an automation

Open an automation, expand **Actions**, open the action builder and choose **Notification**. To change one later, press the pencil next to it.

### The message

- **Subject** is the title of the notification.
- **Message** is its body.
- **Write a separate message for when it resolves** adds a **Resolve message**, sent when the conditions stop holding. Without one, Sproot sends "Resolved at ..., after ..." followed by the condition values.

Press **Insert value** to add live data, such as a sensor reading, at the cursor. The list shows the values available to this automation, grouped and searchable. Each value is inserted as a placeholder, such as `{{sensor:3.temperature}}`, which Sproot fills in when it sends the message.

The **Preview** shows the message as it would be sent right now, with current readings. Switch between **Triggered**, **Reminder** and **Resolved** to see each version.

A message without any placeholders gets the condition values added at the end, so a plain "Frost risk!" still tells you how cold it got.

Placeholders are filled in for messages sent to destinations, and for the notification center in the app, which shows the current readings each time it refreshes.

#### Values you can insert

| Value                                  | Placeholder              | Example                                    |
| -------------------------------------- | ------------------------ | ------------------------------------------ |
| Automation name                        | `{{automation.name}}`    | Frost watch                                |
| State                                  | `{{state}}`              | triggered                                  |
| Time of the event                      | `{{now}}`                | Dec 19, 11:32 PM PST                       |
| Triggered at                           | `{{trigger.time}}`       | Dec 19, 11:32 PM PST                       |
| Resolved at                            | `{{resolve.time}}`       | Dec 20, 7:53 AM PST                        |
| Duration                               | `{{duration}}`           | 8h21m                                      |
| All condition summaries                | `{{conditions}}`         | Bench temperature is 34.2°F (below 35.6°F) |
| All condition summaries when triggered | `{{trigger.conditions}}` | as above, from when it triggered           |
| All condition summaries when resolved  | `{{resolve.conditions}}` | as above, from when it resolved            |

A condition on an on/off output, such as a relay, is summarized by the state it asks for, for example "Fan is off (met when on)". A condition that either state meets reads "always met", and one that neither meets reads "never met". A condition on an output's power is summarized in watts, for example "Pump power is 0 W (below 5 W)".

**Insert value** also lists, for each sensor and output condition of the automation, its summary, its current value, its threshold, and its values when the notification triggered and when it resolved. It lists every sensor reading, every output and the power of every output that measures it as well, whether or not the automation uses them.

The "when resolved" values are empty until the notification resolves, so they belong in the resolve message. They hold the readings from the moment the conditions cleared; `{{conditions}}` in a resolve message holds the readings once **Resolved once clear for** has passed.

Temperatures use the unit set under [notification settings](#notification-settings). A value whose sensor, output or condition has since been deleted is sent as `[missing ...]`. The notification is marked **Refers to deleted items** in the automation's action list, and the editor lists the values to remove or insert again. Deleting a sensor or output also deletes the conditions that use it.

### Where it goes

Pick **Destinations** to send it to. With none, it only appears in the app.

**Severity** decides which destinations get it, by their **Minimum severity**. Every message the notification sends, including reminders, resolves and the data messages described under [When data is unavailable](#when-data-is-unavailable), goes to the same destinations. Services that show a message type display "Resolved" and "data restored" messages as `success`, and "data unavailable" as `warning`.

### Timing

Real sensors are noisy. A temperature hovering right at the threshold would otherwise send a message every few seconds. The timing settings control that:

- **Wait before notifying**: the conditions must hold this long before the notification triggers. Use it to ignore a brief dip.
- **Quiet time between notifications**: after a notification triggers, another trigger within this time waits until it is over, and is then sent only if the conditions still hold.
- **Notify when it resolves**: send a message when the conditions stop holding. A destination only gets it if it got the trigger, so a trigger held back by the hourly limit, or one that failed, isn't followed by a lone "Resolved". Turning the automation off ends its notifications without sending this message.
- **Resolved once clear for**: the conditions must stay clear this long before the notification counts as resolved. A brief recovery doesn't end it. The resolve time recorded, and shown by `{{resolve.time}}`, is when the conditions stopped holding, not when the message was sent.
- **Remind while it stays active**: send a "Still active" reminder at this interval for as long as the conditions hold.

For example, a notification with the subject "Frost watch" that waits 5 minutes, resolves after 10 minutes clear, and reminds every 2 hours:

- 11:27 PM: the bench drops below 2°C.
- 11:32 PM: it has held for 5 minutes. "Frost watch" is sent. `{{trigger.time}}` is 11:27 PM, when the cold began.
- 1:32, 3:32, 5:32 and 7:32 AM: "Still active: Frost watch".
- 7:53 AM: the bench warms above 2°C.
- 8:03 AM: it has stayed clear for 10 minutes. "Resolved: Frost watch" is sent. `{{resolve.time}}` is 7:53 AM and `{{duration}}` is 8h26m.

The notification center in the app follows the same timing. "Frost watch" appears there at 11:32 PM and leaves at 8:03 AM. Between 7:53 and 8:03 AM it says the conditions have cleared. Quiet time doesn't apply to the app, so a trigger held back from destinations still shows there. Dismissing a notification hides it in that browser for a day, or until it resolves if that comes sooner. If it triggers again later, it shows as new.

## When data is unavailable

A notification is only as good as the readings behind it. If a sensor stops reporting, for example because it lost power or its subcontroller dropped off the network, Sproot can't tell whether the conditions are met.

When readings a notification depends on are older than the **Readings are out of date after** setting, or a sensor or a power condition has no reading at all, Sproot sends one **Data unavailable** message to the notification's destinations, and does not trigger or resolve the notification while the data is missing. The notification center in the app keeps showing an active notification and says since when its data has been unavailable. When readings return, it sends **Data restored** and carries on. If the conditions read the same before and after the gap, **Wait before notifying** and **Resolved once clear for** keep counting through it, so a stale reading doesn't start the wait over.

Sproot only treats data as unavailable when it could change the outcome. If the readings it still has settle whether the conditions are met, it goes by those. For example, with "bench below 2°C **and** greenhouse below 5°C", a current bench reading of 10°C means the notification is clear, whatever the greenhouse sensor would say.

"Data unavailable" and "Data restored" are sent as soon as the data changes, without the notification's waiting and quiet times. A sensor that reports only about as often as the **Readings are out of date after** setting can send a pair of them each time it crosses that limit, so set the limit well above how often your slowest sensor reports. If "Data restored" is ready before "Data unavailable" has gone out, neither is sent.

For the first two minutes after Sproot starts, missing data is ignored, so a restart doesn't send a burst of "data unavailable" messages while sensors take their first readings.

## Delivery history

**Settings → Notifications → Delivery history** lists the latest 100 messages to your destinations, newest first. Filter by destination or status to find older ones. Sproot keeps messages for 30 days, and longer for notifications that are still active. Hover over a status to see what it means and, for a failure, why it failed.

| Status     | Meaning                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| pending    | Waiting to be sent, or to be tried again.                                                                                                   |
| sending    | Being handed to Apprise.                                                                                                                    |
| sent       | Apprise accepted it.                                                                                                                        |
| failed     | It could not be delivered.                                                                                                                  |
| expired    | It waited too long to be worth sending.                                                                                                     |
| superseded | A newer message for the same notification replaced it before it was sent, or it was a resolve whose trigger never reached this destination. |
| suppressed | The destination's hourly limit was reached.                                                                                                 |
| cancelled  | Its destination was turned off or deleted before it was sent.                                                                               |

A message replaces only the unsent messages it makes out of date: a resolve replaces its own trigger and reminders, and a reminder replaces an earlier reminder. If a trigger hasn't gone out by the time its resolve is ready, neither is sent, and a resolve is not sent to a destination its trigger never reached. A trigger is never replaced by a "data unavailable" message, and a message already being sent is never replaced.

When a message can't be sent, Sproot tries again after 30 seconds, then waits twice as long each time, up to 15 minutes between tries. A message the service rejects outright, such as one with a wrong address, fails at once. When destinations have failed recently, the top of the Notifications page says so.

## Heartbeat

Notifications can only tell you about a problem while Sproot is running. If the power goes out, the network drops or Sproot crashes, nothing gets sent. A heartbeat covers that: Sproot opens a web address every minute, and an outside service alerts you when the visits stop.

Sproot only sends the heartbeat while its automations are running. If they stop running for two minutes, the heartbeat stops too, even if the server is still up.

Set the address under **Settings → Notifications → Heartbeat URL**. Leave it empty to send no heartbeat. Sproot sends a `GET` request to it. Once saved, the address is stored encrypted and only its start is shown again. To change it, enter a new one; to stop the heartbeat, press **Remove**.

### Healthchecks.io

1. Create a check on [Healthchecks.io](https://healthchecks.io/) with a period of 1 minute and a grace time of a few minutes.
2. Copy its ping URL, which looks like `https://hc-ping.com/<id>`, into **Heartbeat URL**.
3. Choose how Healthchecks.io should alert you under its **Integrations**.

### Uptime Kuma

1. In [Uptime Kuma](https://github.com/louislam/uptime-kuma), add a monitor of type **Push** with a heartbeat interval of 60 seconds.
2. Copy its push URL into **Heartbeat URL**.

Run Uptime Kuma somewhere other than the Sproot computer, or it goes down along with Sproot.

Treat the heartbeat URL like a password: anyone who has it can send heartbeats for your check.

## Notification settings

**Settings → Notifications** also has settings that apply to every notification:

- **Heartbeat URL**: see [Heartbeat](#heartbeat).
- **Temperatures in messages**: °C or °F, for temperatures filled into messages.
- **Readings are out of date after**: how old a reading can be before a notification treats its data as unavailable. The default is 10 minutes, and it can't be less than 1 minute. **Never** turns off the age check, but a sensor or a power condition with no reading at all still counts as unavailable.
- **Drop undelivered messages after**: a message that couldn't be sent for this long is dropped instead of arriving late. The default is 1 hour.
- **Keep notification history for**: how long Sproot keeps records of when notifications triggered and resolved. The default is 90 days.
