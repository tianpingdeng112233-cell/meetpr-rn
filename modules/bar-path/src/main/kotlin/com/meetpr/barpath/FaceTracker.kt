package com.meetpr.barpath

import kotlin.math.*

// FaceTracker
internal class FaceTracker(private val p: Plan, gray: ByteArray, time: Double) {
    private val w = p.source.width
    private val h = p.source.height
    private val r = p.r
    private val outer: Window
    private val local: Window?
    private var offsetX = 0.0
    private var offsetY = 0.0
    val offAxisDeg: Double?

    init {
        val c = p.controls
        var x = p.cx
        var y = p.cy
        val available = min(x, w-x)
        if (available < CIRCLE_ASPECT_MIN*r) c.reject("BAD_CIRCLE")
        val radius = (MASK_RADIUS*r).pixel()
        var mask = FaceMask(w, h, radius, min(MASK_ASPECT, available/radius))
        var seed = mask.template(gray, x, y)
        if (seed == null && available < r) c.reject("BAD_CIRCLE")
        val crossesEdge = radius+v8Hypot(x-x.pixel(), y-y.pixel()) > r
        if ((seed == null || crossesEdge) && !circleHasContrast(gray, w, h, x, y, r)) c.reject("NO_TEXTURE")
        if (seed == null) {
            mask = FaceMask(w, h, ceil(r).toInt()+1, 1.0)
            seed = mask.template(gray, x, y)
        }
        if (seed == null || !mask.hasTexture(gray, x, y)) c.reject("NO_TEXTURE")
        val hub = Hub(x, y)
        val rim = inspectRim(gray, p, hub)
        val inner = min(FACE_MIN_AXIS_PX, (.75*r).toInt())
        val patch = FaceMask(w, h, inner, MASK_ASPECT)
        val center = patch.template(gray, hub.x, hub.y)
        val usable = center != null && min(hub.x, w-hub.x) >= patch.half && patch.hasTexture(gray, hub.x, hub.y) &&
            patch.matchFace(gray, center, hub.x, hub.y, SEARCH_X, SEARCH_Y).psr >= PSR_SOFT
        if (usable) {
            if (!hub.aligned) {
                offsetX = x-hub.x
                offsetY = y-hub.y
            }
            x = hub.x
            y = hub.y
            var span = inner.toDouble()
            while ((span*sqrt(2.0)).pixel() <= r) span *= sqrt(2.0)
            mask = FaceMask(w, h, span.pixel(), min(MASK_ASPECT, min(x, w-x)/span.pixel()))
            seed = mask.template(gray, x, y) ?: center
            if (seed === center) mask = patch
        }
        offAxisDeg = rim?.let { StrictMath.acos(it.aspect)*180/PI }
        val initial = Sample(time, true, x+offsetX, y+offsetY, r, rim?.radius, 1.0, false, 1.0)
        local = if (usable && rim == null && mask.radius > inner)
            Window(patch, center, x, y, rotationModel(gray, w, h, x, y, inner/.75), initial) else null
        outer = Window(mask, seed, x, y, rotationModel(gray, w, h, x, y, if (usable) mask.radius.toDouble() else r), initial)
    }

    // FaceTracker.step
    fun step(gray: ByteArray, t: Double) {
        local?.track(gray, t)
        outer.track(gray, t)
    }

    private inner class Window(
        val mask: FaceMask, val seed: Template, var x: Double, var y: Double,
        val rotation: Rotation?, initial: Sample
    ) {
        val samples = mutableListOf(initial)
        var key = seed
        var stopped = false
        var lostSince: Double? = null
        var lastDt: Double? = null
        var vx = 0.0
        var vy = 0.0

        // FaceTracker.track (timeline has already checked PTS)
        fun track(gray: ByteArray, t: Double) {
            p.controls.check()
            if (stopped) {
                samples.add(Sample(t))
                return
            }
            val dt = t-samples.last().time
            val previous = lastDt
            val periods = if (previous != null && dt >= 1.5*previous) dt/previous else 1.0
            val speed = v8Hypot(vx, vy)
            val factor = min(periods, 2*r/(if (speed == 0.0) 1.0 else speed))
            val px = x+factor*vx
            val py = y+factor*vy
            if (periods == 1.0 || dt >= WINDOW_SECONDS/2) lastDt = dt
            val match = mask.matchFace(gray, key, px, py, SEARCH_X, SEARCH_Y)
            val anchor = mask.matchFace(gray, seed, match.x, match.y, SEED_SEARCH, SEED_SEARCH)
            val gain = ((anchor.q-GAMMA_SOFT)/ANCHOR_RANGE).coerceIn(0.0, 1.0)
            var nx = match.x+gain*(anchor.x-match.x)
            var ny = match.y+gain*(anchor.y-match.y)
            val gamma = if (gain > 0) max(match.q, anchor.q) else match.q
            var gammaAnchor = anchor.q
            if (gamma >= GAMMA_LOST) rotation?.rotatedSeed(gray, w, h, nx, ny)?.let {
                nx = it.x
                ny = it.y
                gammaAnchor = it.q
            }
            val cx = nx+offsetX
            val cy = ny+offsetY
            val partial = cx < r || cx+r > w || cy < r || cy+r > h
            val edge = abs(nx-px) >= SEARCH_X || abs(ny-py) >= SEARCH_Y
            if (!gamma.isFinite() || gamma < GAMMA_LOST || (edge && gamma < ANCHOR_FULL && match.psr < PSR_SOFT)) {
                vx = 0.0
                vy = 0.0
                val since = lostSince ?: t
                lostSince = since
                if (t > since+ABORT_LOST_S) stopped = true
                samples.add(Sample(t, gamma=gamma, partialCircle=partial, gammaAnchor=gammaAnchor))
                return
            }
            lostSince = null
            vx = .7*(nx-x)/periods+.3*vx
            vy = .7*(ny-y)/periods+.3*vy
            x = nx
            y = ny
            if (gamma < KEEP_KEY) {
                val candidate = mask.template(gray, x, y)
                if (candidate != null && !(anchor.q > GAMMA_SOFT && gamma < ANCHOR_FULL &&
                        mask.horizontalOcclusion(key, candidate))) key = candidate
            }
            samples.add(Sample(t, true, cx, cy, r, null, gamma, partial, gammaAnchor))
        }
    }

    // FaceTracker.observations
    private fun observations(): Window {
        if (local == null || local.stopped) return outer
        var since: Double? = null
        var conflict = false
        var lost = 0
        var localLost = 0
        var weak = 0
        var lo = Double.POSITIVE_INFINITY
        var hi = -lo
        var localMin = lo
        var localMax = hi
        for (i in local.samples.indices) {
            if (i % 256 == 0) p.controls.check()
            val a = outer.samples[i]
            val b = local.samples[i]
            val ay = if (a.valid) a.y else null
            val by = if (b.valid) b.y else null
            if (ay != null) { lo = min(lo, ay); hi = max(hi, ay) } else lost++
            if (by != null) { localMin = min(localMin, by); localMax = max(localMax, by) } else localLost++
            if (b.gammaAnchor < GAMMA_SOFT) weak++
            if (ay != null && by != null && a.gammaAnchor < GAMMA_SOFT && b.gammaAnchor >= GAMMA_SOFT &&
                abs(ay-by) > local.mask.radius) {
                if (since == null) since = a.time
                if (a.time-since >= WINDOW_SECONDS) conflict = true
            } else since = null
        }
        if (localLost > lost || localMax-localMin <= SEED_SEARCH) return outer
        if (weak == 0 && (hi-lo <= SEED_SEARCH || localLost < lost)) return local
        return if (conflict && localMax-localMin > hi-lo) local else outer
    }

    // FaceTracker.finish
    fun finish(): Pair<List<Sample>, Boolean> {
        val selected = observations()
        return selected.samples to selected.stopped
    }
}
