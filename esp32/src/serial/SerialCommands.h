#pragma once

/**
 * Reads `@sproot` command lines from USB serial and answers them: `identify`, `provision` and `reset`. Call from
 * loop(). After a successful `provision` or `reset` the device restarts.
 */
void handleSerialCommands();
