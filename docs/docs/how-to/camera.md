---
sidebar_position: 8
title: Camera
---

# Camera

Sometimes sensors and raw metrics can only get you so far. Maybe you're just curious about your plants and want to sneak a peak to see if your microgreens have greened up a bit since coming out of the dark. Maybe you want to see watch your strawberry leaves bob in the breeze of the fans. Or maybe you're worried your cat has parked itself in the middle of your shelf under the warm artificial sun.

Sproot can integrate with a Raspberry Pi Camera Module (and other web cameras) for capturing images, livestreaming video, and archiving images together for timelapse generation. To get started, you'll need to have a web camera with endpoints for capturing and returning an image, and for streaming mjpeg. There's one built into Sproot - just run the `docker compose` "up" command with the `--profiles camera` option to launch it with the app. Then, you can connect to from Sproot with your device's IP address.

## Camera Settings

<p style={{ textAlign: 'center' }}>
  <img src="/docs/img/CameraSettings.png" alt="Camera Settings" style={{ width: '30%', maxWidth: '100%', height: 'auto' }} />
</p>

### Enabling the camera

First, you'll need to make sure you have a Raspberry Pi Camera Module working on your Raspberry Pi. Once that's working, navigate to `Settings -> System` and look for the `Camera Settings` accordion. Update the endpoints with your configuration, turn the `Enable Camera` slider to on, and save your settings. You can also change the name of the camera if you want. Once this is done, click `Save` at the top and you should see `Live View` appear in the nav bar. You can configure additional cameras if you want.

- To disable the camera, just move the `Enable Camera` slider to off and click `Save`. Sproot stops taking images, but keeps the timelapse you already have, even past its retention limits. The limits apply again once you turn the camera back on.
- To fully remove a camera, click `Delete`. This also deletes all of its images and timelapse videos, so download anything you want to keep first.
- If Sproot finds images that don't belong to any of your cameras, like ones left behind by a camera you deleted in an older version, it removes them after 30 days.

Sproot takes an image once a minute. The default service uses a video quality of `1280x960 @ 30fps` to limit bandwidth and processor usage.

### Timelapses

You'll need to have your camera enabled before you can enable timelapses. Navigate to `Settings -> Camera` and turn the `Enable Timelapse` slider to on. This will enable the rest of the form, which you can use to configure your timelapse options. Once you've configured those, click `Save` to save your changes.

#### Timelapse Interval

This setting determines how frequently Sproot will add an image to be archived into the timelapse.

- If you want more frames per second in a video, you'll want to increase this value.

#### Start and End Times

These settings determine when Sproot will add images to be archived.

- Sproot groups images by the day they started on. If you're running overnight, say from 9:00pm to 9:00am, all of the images from that night belong to the day it started, even the ones taken after midnight.

#### Image Retention Limits

These settings effectively determine how many images will go into an archive (at most). Sproot checks them every hour, whenever you save your camera settings, and right before you download a timelapse. Images are removed a whole day at a time, once the last image from that day is past the limit. If you run into the size limit, the oldest days are removed first. Depending on your camera's resolution, these files can take up quite a bit of space. For reference, the Pi Camera 2 images are around 1MB. If you're taking images every 5 minutes for 8 hours a day, that's about 96MB a day.

- You can check how much storage space your device has and how big your timelapses are by looking here:
  - [System](system-status/#system)
  - [Timelapse](system-status/#timelapse)

There's also a button labeled `Clear Timelapse Images` that will delete all of your existing timelapse images. This is useful if you want to start fresh for a new timelapse.

## Managing your Timelapse

<p style={{ textAlign: 'center' }}>
  <img src="/docs/img/LiveView.png" alt="Live View" style={{ width: '30%', maxWidth: '100%', height: 'auto' }} />
</p>
Navigate to the `Live View` tab from the navbar. There will be a dropdown where you can navigate between any cameras you've configured. Below the view port of your lovely camera, you'll find a section labeled with your camera's name and `Timelapse`. Click `Download Video` to get a video of your timelapse, or `Download Images` to get an archive of the images themselves. Pick a range of `Dates` first to only get those days.

### Videos

Sproot makes a video for each day shortly after your timelapse's end time, and joins the days you've picked when you download them. If your timelapse runs all day, each day's video is made after midnight.

- The current day isn't included until it's finished. The text under the buttons tells you how many days are ready.
- If you already have images from before Sproot made videos, it'll work through them one day at a time, newest first. On a Raspberry Pi, expect this to take about a minute for every 200 images.
- Videos play at 30 images per second, and are at most 1920x1080.
- A day's video is removed along with its images. Videos don't count towards your size limit, but they're much smaller than the images they're made from.
- Joining a video briefly needs as much free storage space as the video you're downloading.

### Images

- The archive is put together while it downloads, so it always includes your latest images and doesn't take up any extra storage space. Large archives can take a while to download, so picking a range of dates is a good idea for longer timelapses.
- Each camera can only have one download running at a time. Old images aren't removed, and `Clear Timelapse Images` won't work, until it finishes.
