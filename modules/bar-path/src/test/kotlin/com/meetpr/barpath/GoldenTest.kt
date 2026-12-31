package com.meetpr.barpath

import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CancellationException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import kotlin.math.abs

class GoldenTest {
    @Test fun comparator() {
        for (f in fixtures()) {
            f.frames()
            f.params()
            f.compare("expected", f.expected)
            f.compare("stages", f.stages)
            f.compare("suggestion", f.suggestion)
            val bad = f.expected.deepCopy()
            if (bad.has("error")) bad["error"].asJsonObject.addProperty("code", "WRONG")
            else bad["reps"].asJsonArray[0].asJsonObject.addProperty("mean", -1)
            assertThrows(AssertionError::class.java) { f.compare("expected", bad) }
        }
    }

    @Test fun numericBoundaries() {
        assertEquals(.813, fixed("aspect", .8125), 0.0)
        assertEquals(-2.67, fixed("travelCM", -2.675), 0.0)
        assertEquals(-3.0, fixed("sgNEquivalent", -2.5), 0.0)
        val f = fixtures().first()
        fun mean(v: Double) = gson.toJsonTree(mapOf("reps" to listOf(mapOf("mean" to v))))
        f.compare("expected", mean(.3381), mean(.3331))
        // Pixel limits apply in normalized units, before the journal rounds the deltas.
        fun y(value: Double) = gson.toJsonTree(mapOf("y" to value))
        f.compare("suggestion", y(.5+1.0/f.height), y(.5))
        assertThrows(AssertionError::class.java) { f.compare("suggestion", y(.5+1.0/f.height+2e-12), y(.5)) }
        assertThrows(AssertionError::class.java) { f.compare("expected", mean(.338100000002), mean(.3331)) }
    }

    @Test fun countsAreNeverRounded() {
        val f = fixtures().first { it.name == "squat" }
        for (key in listOf("detected", "expected", "used")) {
            val bad = f.expected.deepCopy()
            bad["count"].asJsonObject.addProperty(key, 5.4)
            assertThrows(AssertionError::class.java) { f.compare("expected", bad) }
        }
    }

    @Test fun diagnosticsAreNotOptional() {
        val f = fixtures().first { it.name == "squat" }
        val bad = f.expected.deepCopy()
        val candidates = bad["diagnostics"].asJsonObject["rejectedCandidates"].asJsonArray
        candidates[0].asJsonObject.addProperty("amp", .5)
        val error = assertThrows(AssertionError::class.java) { f.compare("expected", bad) }
        assertTrue(error.message.orEmpty().contains("diagnostics.rejectedCandidates[0].amp"))
        val missing = f.expected.deepCopy()
        missing["diagnostics"].asJsonObject["scale"].asJsonObject.remove("rimSpread")
        assertThrows(AssertionError::class.java) { f.compare("expected", missing) }
    }

    @Test fun tracking() {
        for (f in fixtures()) {
            val expected = f.stages.deepCopy()
            expected.remove("reps") // Boundaries are checked against the final measurement.
            val actual = try {
                val plan = prepare(f.source(), f.params(), Controls())
                val t = track(plan, f.frames())
                gson.toJsonTree(mapOf(
                    "samples" to t.samples.map { s -> mapOf("time" to s.time, "valid" to s.valid,
                        "x" to s.x, "y" to s.y, "r" to s.r, "rimRadiusPx" to s.rimRadiusPx) },
                    "scale" to resolveScale(t.samples, plan.r), "seed" to plan.seedDiagnostics(t.samples[plan.seed]),
                    "gamma" to t.samples.map { it.gamma }, "dark" to t.dark,
                    "partialCircle" to t.samples.map { if (it.partialCircle) 1 else 0 },
                    "offAxisDeg" to t.offAxisDeg, "trackLost" to t.trackLost,
                    "compressed" to t.compressed, "cameraUnstable" to t.cameraUnstable))
            } catch (e: MeasurementError) {
                gson.toJsonTree(mapOf("samples" to emptyList<Int>(), "trackingError" to e.code,
                    "scale" to null, "seed" to null))
            }
            println("track ${f.name} ${f.compare("stages", actual, expected)}")
        }
    }

    @Test fun rimCenterMatchesV8AtOneUlp() {
        val pixels = ByteArray(128*128) { i ->
            val dx = (i%128-67)/.85
            val dy = i/128-67
            if (dx*dx+dy*dy in 25.0..100.0) 255.toByte() else 0
        }
        val source = Source(128, 128, doubleArrayOf(0.0))
        // Node ada0db0: only the larger radius puts the paired rings within r/9.
        for ((radius, center) in listOf(.2983106733130747 to 64.0, .29831067331307476 to 67.0)) {
            val request = Request(0.0, 1.0, Circle(0.0, .5, .5, radius), .45, "squat")
            val seed = track(prepare(source, request, Controls())) { pixels }.samples.single()
            assertTrue(seed.valid)
            assertEquals("radius=$radius", center to center, seed.x to seed.y)
        }
    }

    @Test fun analysis() {
        for (f in fixtures()) f.verify("analysis") { f.replay() }
    }

    @Test fun endToEnd() {
        val start = System.nanoTime()
        for (f in fixtures()) {
            val progress = mutableListOf<Double>()
            f.verify("measure") {
                val result = BarPath.measure(f.source(), f.params(), f.frames(), progress = { progress.add(it) })
                assertEquals(1.0, progress.last(), 0.0)
                assertProjections(result)
                result
            }
            assertEquals(0.0, progress.first(), 0.0)
            assertTrue(progress.all { it in 0.0..1.0 })
            assertEquals(progress.sorted(), progress)
        }
        println("15 end-to-end seconds ${(System.nanoTime()-start)/1e9}")
    }

    @Test fun suggestions() {
        for (f in fixtures()) {
            val req = f.params()
            val circle = BarPath.suggestCircle(f.source(), f.frames(), req.startSeconds, req.endSeconds)
            if (!f.suggestion.isJsonNull) {
                val actual = requireNotNull(circle) { f.name }
                assertEquals(f.name, f.suggestion.asJsonObject["time"].asDouble, actual.time, 0.0)
                assertEquals(f.name, f.suggestion.asJsonObject["aspect"].asDouble, fixed("aspect", actual.aspect), 0.0)
            }
            val deltas = f.compare("suggestion", gson.toJsonTree(circle))
            println("suggest ${f.name} $deltas aspect=${circle?.aspect}")
        }
    }

    @Test fun fourVoteThreshold() {
        // At r=8 the center bin reaches 4 only if every vote is written back as Float32.
        fun level(i: Int) = when { i < 16 -> 0; i < 32 -> 24; else -> 8 }
        val pixels = ByteArray(48*48) { (level(it%48)+level(it/48)).toByte() }
        val change = ByteArray(pixels.size) { (128-pixels[it]).toByte() }
        val found = Controls().plateCandidates(pixels, 48, 48, change)
        assertTrue(found.any { abs(it.x-24.5) <= 1 && abs(it.y-24.5) <= 1 })
    }

    @Test fun downsampleTie() {
        // The far corner contributes 2^-20 before Float32 writeback.
        val pixels = FloatArray(64*64) { 128f+it%2 }
        pixels[63*64+63] += 1f
        var image = Image(64, 64, pixels)
        val controls = Controls()
        repeat(5) { image = image.downsample2(controls) }
        assertEquals(128.5, image.values[3].toDouble(), 0.0)
    }

    @Test fun downsampleRoundsAtEachLevel() {
        // Node ada0db0: delaying Float32 writeback until level six gives 128.50001525878906.
        val pixels = FloatArray(128*128) { 128f+it%2 }
        pixels[125*128+125] += 15f
        var image = Image(128, 128, pixels)
        val controls = Controls()
        repeat(6) { image = image.downsample2(controls) }
        assertEquals(128.5, image.values[3].toDouble(), 0.0)
    }

    @Test fun suggestionRoundsTiesToEven() {
        // Swapped disks downsample to 126.5 and 138, exactly 12 levels apart after clamping.
        val source = Source(240, 400, doubleArrayOf(0.0, 1.0))
        val actual = BarPath.suggestCircle(source, { frame ->
            val pixels = ByteArray(240*400) { 100 }
            for ((index, cy) in listOf(50, 150).withIndex()) {
                for (y in -16..16) for (x in -16..16) if (x*x+y*y <= 256)
                    pixels[2*((cy+y)*240+60+x)] = (if (index == frame) 206 else 252).toByte()
            }
            pixels
        })
        val circle = requireNotNull(actual)
        assertEquals(0.0, circle.time, 0.0)
        assertEquals(.5, circle.x, 0.0)
        assertEquals(.75, circle.y, 0.0)
        assertEquals(32.0/240, circle.radius, 0.0)
        assertEquals(.990, fixed("aspect", circle.aspect), 0.0)
    }

    @Test fun stationaryMetrics() {
        val f = fixtures().first { it.name == "squat" }
        f.replay { tracked ->
            val p = prepare(f.source(), f.params(), Controls())
            val first = analyzeTracked(p, tracked.samples).reps.first()
            assertEquals(.6667, first.homeDwell, 0.0)
            assertEquals(.2999999999999998, first.pauseDuration, 0.0)
            assertEquals(0.0, first.dwellDetected, 0.0)
            assertEquals(.38483417240750654, requireNotNull(first.stickV), 1e-12)
            tracked
        }
    }

    @Test fun missingFrameValuesProduceInvalidPlaceholders() {
        val result = fixtures().first { it.name == "squat" }.replay()
        val frame = MotionFrame(.25, true, .4, .5, 1.0)
        assertProjections(result.copy(frames = listOf(
            frame.copy(x = null), frame.copy(y = null), frame.copy(velocity = null), frame.copy(valid = false), frame
        )))
    }

    @Test fun shootingFlagsAndProjection() {
        val f = fixtures().first { it.name == "squat" }
        val flagged = f.replay { t -> t.copy(
            samples=t.samples.map { it.copy(partialCircle=true, gamma=.18) },
            compressed=true, cameraUnstable=true, offAxisDeg=31.0, dark=IntArray(t.samples.size) { 1 }
        ) }
        assertEquals(listOf("compressed", "unstable", "oblique"), flagged.doubts)
        assertEquals(.18, flagged.diagnostics.qMin, 0.0)
        assertTrue(flagged.requiresReview)
        for (r in flagged.reps) {
            assertEquals(listOf("outOfFrame", "dark"), r.doubts)
            assertEquals("low", r.confidence)
            assertEquals("SHOOTING", r.confidenceReasons.first())
        }
        assertProjections(flagged)
        val mixed = flagged.copy(
            doubts=listOf("unstable", "oblique"),
            frames=listOf(MotionFrame(.01, true, .5, .6, null), MotionFrame(.02, false, null, null, null)),
            reps=flagged.reps.map { it.copy(doubts=listOf("oblique", "dark"), meanThreshold=null,
                thresholdStart=null, thresholdEnd=null) })
        assertProjections(mixed)
        assertEquals("shake", mixed.toAndroid().reason)
        assertEquals("angle", mixed.toAndroid().reps[0].reason)
        val error = assertThrows(MeasurementError::class.java) { f.replay { it.copy(trackLost=true) } }
        assertEquals("TRACK_LOST", error.code)
    }

    @Test fun maskEdgeMatchesV8AtOneUlp() {
        // Node, ada0db0: the mask crosses the edge and the full circle fails hasTexture.
        val pixels = ByteArray(16*16)
        pixels[8*16+8] = 2
        pixels[8*16+9] = 2
        val circle = Circle(0.0, .51171875, .509765625, .20275439389825517)
        val error = assertThrows(MeasurementError::class.java) {
            BarPath.measure(Source(16, 16, doubleArrayOf(0.0)), Request(0.0, 1.0, circle, .45, "squat"), { pixels })
        }
        assertEquals("NO_TEXTURE", error.code)
    }

    @Test fun rejectionCodes() {
        val f = fixtures().first { it.name == "squat" }
        val s = f.source()
        val req = f.params()
        fun refusal(code: String, source: Source = s, request: Request = req, frame: (Int) -> ByteArray = { byteArrayOf() }) {
            val e = assertThrows(MeasurementError::class.java) { BarPath.measure(source, request, frame) }
            assertEquals(code, e.code)
        }
        refusal("BAD_SOURCE", Source(s.width, s.height, doubleArrayOf()))
        refusal("BAD_FRAME")
        refusal("BAD_TRIM", request=req.copy(endSeconds=0.0))
        refusal("EMPTY_TRIM", Source(s.width, s.height, doubleArrayOf(-1.0)))
        refusal("BAD_CIRCLE", request=req.copy(circle=null))
        refusal("BAD_DIAMETER", request=req.copy(diameterM=.51))
        refusal("BAD_COUNT", request=req.copy(expectedReps=0))
        refusal("BAD_LIFT", request=req.copy(lift="unknown"))
        refusal("SEED_TIME_GAP", Source(s.width, s.height, doubleArrayOf(0.0)))
        val frame = f.frames()
        refusal("TRACK_LOST") { i -> if (s.times[i] <= .3) frame(i) else ByteArray(s.width*s.height) }
    }

    @Test fun timesAreRelativeToNonzeroTrimStart() {
        val f = fixtures().first { it.name == "bench-tail" }
        val original = f.replay()
        val request = f.params()
        val circle = requireNotNull(request.circle)
        val shift = 2.0
        val times = f.source().times.map { it+shift }.toDoubleArray()
        val shifted = BarPath.measure(Source(f.width, f.height, times), request.copy(
            startSeconds = request.startSeconds+shift, endSeconds = request.endSeconds+shift,
            circle = circle.copy(time = circle.time+shift)
        ), f.frames())
        assertEquals(original.diagnostics.seedTime+shift, shifted.diagnostics.seedTime, 0.0)
        assertArrayEquals(original.frames.map { it.time }.toDoubleArray(),
            shifted.frames.map { it.time }.toDoubleArray(), 1e-12)
        assertEquals(original.reps.size, shifted.reps.size)
        for ((a, b) in original.reps.zip(shifted.reps)) {
            fun times(r: Repetition) = listOf(r.start, r.bottom, r.top, r.end, r.thresholdStart, r.thresholdEnd)
            for ((before, after) in times(a).zip(times(b))) {
                if (before == null) assertNull(after)
                else assertEquals(before, requireNotNull(after), 1e-12)
            }
        }
    }

    @Test fun originalIndicesAndReusableFrame() {
        val f = fixtures().first { it.name == "squat" }
        val s = f.source()
        val times = doubleArrayOf(Double.NaN, 0.0, 0.0, -.1)+s.times.drop(1).toDoubleArray()
        val frame = f.frames()
        val scratch = ByteArray(s.width*s.height)
        val result = BarPath.measure(Source(s.width, s.height, times), f.params(), { i ->
            assertTrue(i == 1 || i >= 4)
            frame(if (i == 1) 0 else i-3).copyInto(scratch)
        })
        assertEquals(listOf(TimingError(0, "NON_FINITE_PTS"), TimingError(2, "NON_MONOTONIC_PTS")),
            result.diagnostics.timingErrors)
        assertEquals(s.times.size, result.diagnostics.timedSamples)
        assertEquals(f.replay().frames, result.frames)
    }

    @Test fun cancellationDuringAnalysis() {
        // The small step reaches the derivative fit. The large step loses all interior
        // samples to the speed filter, so interrupt it during the second excursion scan.
        for ((step, checkpoint) in listOf(.01 to 1200, 2.0 to 512)) {
            val times = DoubleArray(12000) { it/1000.0 }
            val samples = times.mapIndexed { i, t -> Sample(t, true, 50.0, 50.0+(i%2)*step, 30.0, gamma=1.0) }
            val tracked = Tracked(samples, IntArray(times.size), null, false, false, false)
            val request = Request(0.0, 12.0, Circle(0.0, .5, .3, .3), .30, "squat")
            val reached = CountDownLatch(1)
            val cancel = CountDownLatch(1)
            var analyzing = false
            var checks = 0
            val controls = Controls(cancelled = {
                if (analyzing && ++checks == checkpoint) {
                    reached.countDown()
                    assertTrue(cancel.await(5, TimeUnit.SECONDS))
                    // This poll started before cancellation. Require another check to observe it.
                    false
                } else cancel.count == 0L
            })
            val plan = prepare(Source(100, 180, times), request, controls)
            val worker = FutureTask {
                analyzing = true
                assertThrows(CancellationException::class.java) { analyze(plan, tracked) }
                System.nanoTime()
            }
            Thread(worker).start()
            assertTrue(reached.await(5, TimeUnit.SECONDS))
            val start = System.nanoTime()
            cancel.countDown()
            val delay = (worker.get(5, TimeUnit.SECONDS)-start)/1e6
            assertTrue(checks > checkpoint)
            println("analysis cancellation $step after $checkpoint checks $delay ms")
            assertTrue(delay in 0.0..300.0)
        }
    }

    @Test fun cancellationDuringTrackingAndSuggestion() {
        val f = fixtures().first { it.name == "squat" }
        val frame = f.frames()
        var start = 0L
        assertThrows(CancellationException::class.java) {
            BarPath.measure(f.source(), f.params(), frame, { start != 0L }) { if (it >= .1) start = System.nanoTime() }
        }
        val ms = (System.nanoTime()-start)/1e6
        println("tracking cancellation $ms ms")
        assertTrue(ms < 300)
        var reads = 0
        var checks = 0
        assertThrows(CancellationException::class.java) {
            BarPath.suggestCircle(f.source(), { reads++; frame(it) }, cancelled={ reads >= 15 && ++checks > 12 })
        }
        assertEquals(15, reads)
        assertThrows(CancellationException::class.java) {
            BarPath.measure(f.source(), f.params(), { reads++; byteArrayOf() }, cancelled={ reads > 15 })
        }
        f.verify("retry") { BarPath.measure(f.source(), f.params(), frame) }
    }

    @Test fun cancellationAtTrackLostExitOverridesRefusal() {
        val f = fixtures().first { it.name == "squat" }
        var armed = false
        var polls = 0
        val plan = prepare(f.source(), f.params(), Controls(cancelled = { armed && ++polls > 1 }))
        val lost = Tracked(emptyList(), intArrayOf(), null, true, false, false)
        assertEquals("TRACK_LOST", assertThrows(MeasurementError::class.java) { analyze(plan, lost) }.code)
        // Arm cancellation after analyze's entry poll, immediately before reject.
        armed = true
        assertThrows(CancellationException::class.java) { analyze(plan, lost) }
    }

    @Test fun cancellationWinsOverNoReps() {
        // Empty observations go directly to the insufficient-samples refusal.
        val f = fixtures().first { it.name == "squat" }
        var cancelled = false
        val plan = prepare(f.source(), f.params(), Controls(cancelled={ cancelled }))
        assertEquals("NO_REPS", assertThrows(MeasurementError::class.java) {
            analyzeTracked(plan, emptyList())
        }.code)
        cancelled = true
        assertThrows(CancellationException::class.java) { analyzeTracked(plan, emptyList()) }
    }
}
