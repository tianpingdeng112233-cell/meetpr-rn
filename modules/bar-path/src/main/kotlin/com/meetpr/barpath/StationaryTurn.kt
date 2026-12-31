package com.meetpr.barpath

import kotlin.math.*

// supportsSplitTurn
private fun Series.supportsSplitTurn(a: Int, b: Int, best: Turn): Boolean {
    val count = b-a+1
    var sx = 0.0
    var sx2 = 0.0
    var sy = 0.0
    for (i in a..b) {
        val x = t[i]-best.t
        sx += x
        sx2 += x*x
        sy += raw[i]
    }
    var uu = 0.0
    var uv = 0.0
    var vv = 0.0
    var uz = 0.0
    var vz = 0.0
    var zz = 0.0
    for (i in a..b) {
        val x = t[i]-best.t
        val u = x-sx/count
        val v = x*x-sx2/count
        val z = raw[i]-sy/count
        uu += u*u
        uv += u*v
        vv += v*v
        uz += u*z
        vz += v*z
        zz += z*z
    }
    val det = uu*vv-uv*uv
    if (det <= 0) return false
    val single = zz-(vv*uz*uz-2*uv*uz*vz+uu*vz*vz)/det
    return single > 4*max(0.0, best.loss)
}

// fitStationaryTurn
internal fun Series.fitStationaryTurn(i: Int, sign: Int, estimate: Turn, slow: Boolean, flat: Boolean,
                                      extended: Boolean = false): Turn? {
    val longTurn = extended || slow && estimate.mode == "quiet"
    var center = if (longTurn && !extended) estimate.boundary(sign > 0) else t[i]
    var a = i
    var b = i
    var best: Turn? = null
    val y = raw

    // fitStationaryTurn.fit
    fun fit(turn: Double) {
        var l2 = 0.0
        var l4 = 0.0
        var r2 = 0.0
        var r4 = 0.0
        var ly = 0.0
        var ry = 0.0
        var z = 0.0
        var zz = 0.0
        val count = b-a+1
        for (j in a..b) {
            val d = (y[j]-y[i])*sign
            val x = t[j]-turn
            val s = x*x
            if (x < 0) { l2 += s; l4 += s*s; ly += s*d }
            else { r2 += s; r4 += s*s; ry += s*d }
            z += d
            zz += d*d
        }
        if (l4 <= 0 || r4 <= 0) return
        var h = 0.0
        var l = 0.0
        var r = 0.0
        if (!flat) {
            val den = count-l2*l2/l4-r2*r2/r4
            if (den <= 1e-9) return
            h = (z-l2*ly/l4-r2*ry/r4)/den
            l = (ly-h*l2)/l4
            r = (ry-h*r2)/r4
            if (l < 0 && r < 0) return
        }
        if (if (flat) sign > 0 else l < 0) {
            h = (z-r2*ry/r4)/(count-r2*r2/r4)
            l = 0.0
            r = (ry-h*r2)/r4
        } else if (flat || r < 0) {
            h = (z-l2*ly/l4)/(count-l2*l2/l4)
            l = (ly-h*l2)/l4
            r = 0.0
        }
        if (!(l >= 0 && r >= 0)) return
        val loss = zz-(h*z+l*ly+r*ry)
        val current = best
        if (current == null || loss < current.loss) best = Turn(turn, y[i]+h*sign, "asymmetric", loss=loss, l=l, r=r)
    }
    val support = when { extended -> .62; longTurn -> .40; flat -> .25; else -> .21 }
    val activeSpan = if (extended) .45 else .27
    for (pass in 0..1) {
        controls.check()
        val span = when {
            extended -> if (pass == 0) .5 else activeSpan
            longTurn -> if (pass == 0) .4 else .27
            else -> if (pass == 0) .20 else .135
        }
        val rest = if (extended && pass == 1) .17 else span
        val spanL = if (sign > 0) rest else span
        val spanR = if (sign > 0) span else rest
        a = i
        while (a > 0 && t[a] > center) a--
        while (a+1 < n && t[a+1] <= center) a++
        b = a
        while (a > 0 && t[a-1] >= center-spanL-CLOCK_EPS_S) a--
        while (b < n-1 && t[b+1] <= center+spanR+CLOCK_EPS_S) b++
        if (flat) { a = max(a, left[i]+1); b = min(b, right[i]-1) }
        if (b-a < (if (flat) 5 else 6)) return null
        if (!flat && missingBetween(center-support, center+support)) return null
        best = null
        val range = if (longTurn) (if (pass == 0) .30 else .09) else (if (pass == 0) .12 else .045)
        for (m in -12..12) fit(center+m*range/12)
        center = best?.t ?: return null
    }
    for (m in -8..8) fit(center+m*.0005)
    val fit = best ?: return null
    val l = checkNotNull(fit.l)
    val r = checkNotNull(fit.r)
    val free = if (l > 0 && r > 0) 4 else 3
    val rms = sqrt(max(0.0, fit.loss)/max(1, b-a+1-free))
    if (fit.t < t[a+(if (flat && sign > 0) 1 else 2)] ||
        fit.t > t[b-(if (flat && sign < 0) 1 else 2)]) return null
    if (flat) {
        val idle = if (sign > 0) fit.t-t[left[i]] else t[right[i]]-fit.t
        val move = if (sign > 0) t[b]-fit.t else fit.t-t[a]
        if (idle < .06 || move < (if (extended) .40 else .10)) return null
    } else if (missingBetween(fit.t-support, fit.t+support)) return null
    val active = if (sign > 0) r else l
    val maxErr = max(.00125, 2*sigma)
    val measurable = if (longTurn) active*activeSpan*activeSpan >= .004 else active*.10 >= (if (flat) .05 else MIN_SPEED_ON)
    if (!measurable || rms > maxErr || 2*max(r, l) > ACCEL_LIMIT) return null
    if (min(l, r) > .4*max(l, r) && !supportsSplitTurn(a, b, fit)) return null
    if (flat) {
        var residual = 0.0
        var count = 0
        for (w in a..b) {
            if ((t[w]-fit.t)*sign > 0) continue
            val error = y[w]-fit.y
            residual += error*error
            count++
        }
        if (rms > .001 || count < 2 || residual > count*.001*.001) return null
    }
    for (side in listOf(-1, 1)) {
        val c = if (side < 0) l else r
        var count = 0
        var ss = 0.0
        var scale = 0.0
        val span = when { extended -> if (side == sign) .60 else .26; longTurn -> .39; else -> null }
        var j = if (side < 0) a-1 else b+1
        while (j in left[i]..right[i]) {
            val dt = t[j]-fit.t
            if (abs(dt) > (span ?: if (flat && count == 0) .25 else .21)+CLOCK_EPS_S) break
            val pred = c*dt*dt
            val e = (y[j]-fit.y)*sign-pred
            ss += e*e
            scale += pred*pred
            count++
            j += side
        }
        if (count < 1 || ss > count*4*maxErr*maxErr+.04*scale) return null
    }
    return fit
}

// supportedTurn
internal fun Series.supportedTurn(i: Int, sign: Int, estimate: Turn, slow: Boolean): Turn {
    if (slow) {
        var j = i
        val threshold = .25*MIN_SPEED_ON
        val quiet = V[i] < threshold
        val dir = if (quiet) sign else -sign
        while (j > left[i] && j < right[i] && abs(t[j]-t[i]) < 2 && (V[j] < threshold) == quiet) j += dir
        fitStationaryTurn(j, sign, estimate, true, true, true)?.let { return it }
    }
    return fitStationaryTurn(i, sign, estimate, slow, true) ?: fitStationaryTurn(i, sign, estimate, slow, false) ?: estimate
}
