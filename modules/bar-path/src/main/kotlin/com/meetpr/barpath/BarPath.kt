package com.meetpr.barpath

/**
 * Synchronous, run off the UI thread. Supply one upright unsigned 8-bit gray plane per original
 * PTS index, no row padding. The provider may reuse its buffer on the next call. Both time inputs
 * and trim bounds are in seconds. Circle radius and x use width, y uses height.
 * MeasurementError.code carries a refusal. Cancellation throws CancellationException.
 */
object BarPath {
    // vbt-engine.measure
    fun measure(
        source: Source, request: Request, frame: (Int) -> ByteArray,
        cancelled: () -> Boolean = { false }, progress: (Double) -> Unit = {}
    ): Measurement {
        val plan = prepare(source, request, Controls(cancelled, progress))
        return analyze(plan, track(plan, frame))
    }

    // vbt-engine.suggestCircle
    fun suggestCircle(
        source: Source, frame: (Int) -> ByteArray, startSeconds: Double = 0.0,
        endSeconds: Double = Double.MAX_VALUE, cancelled: () -> Boolean = { false }
    ): SuggestedCircle? {
        val controls = Controls(cancelled)
        val indices = timeline(source, startSeconds, endSeconds, controls).indices
        val circle = controls.suggestCircle(source, frame, indices)
        controls.check()
        return circle
    }
}
