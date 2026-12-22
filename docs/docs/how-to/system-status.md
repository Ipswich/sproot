---
sidebar_position: 9
title: System Status
---

# System Status

Not much actionable here, but always a good thing to know about. If you're ever curious about how Sproot is performing, you can checkout the system's status by navigating to `Settings -> System` and expanding the `Status` accordion.

Additionally, if you need to restart sproot, there's a big ol' `Restart` button at the bottom of this page. Click it and confirm. This will kill the container, causing it to come back online. Hang out on this page, a modal with a "Server is offline, (This will disappear when we're back!)" sort of message will appear until things are back online.

If you've turned on [login](/how-to/users), only admins see the `Restart` button and the log stream.

<p style={{ textAlign: 'center' }}>
  <img src="/docs/img/SystemStatus.png" alt="System Status" style={{ width: '30%', maxWidth: '100%', height: 'auto' }} />
</p>

## Process

This section contains some common metrics for processes, that mostly relate to performance and volatile resource usage.

- Uptime
- Memory Usage
- Heap Usage
- CPU Usage

## System

This section contains information about the storage state of the device. Unless you're seriously low on storage, not a big deal.

- Total Disk Size
- Free Disk Size

## Database

This section contains some stats about the database. Most of these aren't relevant and are primarily surfaced just for debugging purposes. Unless any of these numbers look way too huge, also not a big deal.

- Database Size
- Connections Free
- Connections Used
- Pending Acquires
- Pending Creates

## Timelapse

This section contains details for the attached camera and its features.

- Image Count
- Total Image Size

## Log Stream

This section contains a livestream of the logs. Unless you're actively trying to debug something, there's probably not a lot of interesting stuff here. Occasionally errors will flip through, but unless the app is actively crashing, you can just ignore them. Think of them as "gracefully handled" errors. Unexpected, but shrugged off.
