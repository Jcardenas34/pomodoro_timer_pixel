package com.juancardenas.pixelpomodoro;

import java.util.function.LongSupplier;

/** Wall-clock time in epoch milliseconds; tests replace the source. */
final class Clock {
    static LongSupplier source = System::currentTimeMillis;

    private Clock() {}

    static long now() {
        return source.getAsLong();
    }
}
