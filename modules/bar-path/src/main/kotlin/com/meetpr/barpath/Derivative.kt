package com.meetpr.barpath

import kotlin.math.*

// invertSquare
internal fun invertSquare(m: DoubleArray, n: Int): DoubleArray? {
    val a = Array(n) { i -> DoubleArray(2*n) { j ->
        when { j < n -> m[i*n+j]; j == n+i -> 1.0; else -> 0.0 }
    } }
    for (i in 0 until n) {
        var piv = i
        for (k in i+1 until n) if (abs(a[k][i]) > abs(a[piv][i])) piv = k
        if (abs(a[piv][i]) < 1e-300) return null
        val row = a[piv]
        a[piv] = a[i]
        a[i] = row
        val d = row[i]
        for (j in row.indices) row[j] /= d
        for (k in 0 until n) {
            val f = a[k][i]
            if (k == i || f == 0.0) continue
            for (j in row.indices) a[k][j] -= f*row[j]
        }
    }
    return DoubleArray(n*n) { a[it/n][n+it%n] }
}

internal class Derivative(val y: DoubleArray, val v: DoubleArray, val count: DoubleArray, val noiseGain: Double)

// derivative
internal fun Controls.derivative(t: DoubleArray, y: DoubleArray, blocks: Blocks): Derivative {
    val n = t.size
    val ys = y.copyOf()
    val v = DoubleArray(n)
    val count = DoubleArray(n)
    val gains = mutableListOf<Double>()
    val half = WINDOW_SECONDS/2
    val size = POLY_ORDER+1
    val g = DoubleArray(size*size)
    val b = DoubleArray(size)
    val tau = DoubleArray(n)
    val powers = DoubleArray(size)
    var lo = 0
    var hi = 0
    for (i in t.indices) {
        if (i%16 == 0) check()
        val left = blocks.left[i]
        val right = blocks.right[i]
        if (lo < left) { lo = left; hi = left }
        while (lo < i && t[i]-t[lo] > half*(1+1e-9)) lo++
        while (hi < right && t[hi+1]-t[i] <= half*(1+1e-9)) hi++
        hi = max(hi, i)
        var a0 = lo
        var a1 = hi
        while (a1-a0+1 < size+1 && (a0 > left || a1 < right)) {
            val dl = if (a0 > left) t[i]-t[a0-1] else Double.POSITIVE_INFINITY
            val dr = if (a1 < right) t[a1+1]-t[i] else Double.POSITIVE_INFINITY
            if (dl <= dr) a0-- else a1++
        }
        val m = a1-a0+1
        count[i] = m.toDouble()
        if (m < 2) continue
        var hs = 0.0
        for (j in a0..a1) {
            tau[j-a0] = t[j]-t[i]
            hs = max(hs, abs(tau[j-a0]))
        }
        if (hs <= 0) continue
        val pe = min(size, m)
        g.fill(0.0)
        b.fill(0.0)
        for (j in 0 until m) {
            val tn = tau[j]/hs
            var pw = 1.0
            for (k in 0 until pe) { powers[k] = pw; pw *= tn }
            for (k in 0 until pe) {
                b[k] += powers[k]*y[a0+j]
                for (q in 0 until pe) g[k*pe+q] += powers[k]*powers[q]
            }
        }
        val inv = invertSquare(g, pe) ?: continue
        var c0 = 0.0
        var c1 = 0.0
        for (k in 0 until pe) { c0 += inv[k]*b[k]; c1 += inv[pe+k]*b[k] }
        ys[i] = c0
        if (inv[pe+1] > 0) gains.add(sqrt(inv[pe+1])/hs)
        v[i] = c1/hs
    }
    return Derivative(ys, v, count, if (gains.isEmpty()) 0.0 else median(gains.toDoubleArray()))
}

// diffArray
internal fun diffArray(a: DoubleArray) = DoubleArray(max(0, a.size-1)) { a[it+1]-a[it] }

// percentile / percentileSorted
internal fun percentile(a: DoubleArray, p: Double): Double {
    val s = a.sortedArray()
    val idx = p.coerceIn(0.0, 1.0)*s.lastIndex
    val lo = idx.toInt()
    return s[lo]+(s[ceil(idx).toInt()]-s[lo])*(idx-lo)
}

// mad
internal fun mad(a: DoubleArray): Double {
    val mid = median(a)
    return median(DoubleArray(a.size) { abs(a[it]-mid) })
}

internal class Blocks(val left: IntArray, val right: IntArray)
internal class Hole(val start: Double, val end: Double)
internal class Gaps(val times: List<Double>, val exits: List<Double>, val holes: List<Hole>) {
    // observationBlocks
    fun observationBlocks(t: DoubleArray): Blocks {
        val left = IntArray(t.size)
        val right = IntArray(t.size)
        var first = 0
        var g = 0
        var h = 0
        for (i in 1 until t.size) {
            while (g < times.size && times[g] <= t[i-1]) g++
            while (h < holes.size && holes[h].end <= t[i-1]) h++
            if ((g < times.size && times[g] < t[i]) || (h < holes.size && holes[h].start < t[i])) {
                right.fill(i-1, first, i)
                first = i
            }
            left[i] = first
        }
        right.fill(t.lastIndex, first)
        return Blocks(left, right)
    }
}

// estimateSigmaY
private fun Controls.estimateSigmaY(t: DoubleArray, y: DoubleArray, blocks: Blocks): Double {
    var best = Double.POSITIVE_INFINITY
    for (i in t.indices) {
        if (i%32 == 0) check()
        var j = i
        while (j < blocks.right[i] && t[j+1]-t[i] <= .4+CLOCK_EPS_S) j++
        val m = j-i+1
        if (m < 5) continue
        var st = 0.0
        var sy = 0.0
        var stt = 0.0
        var sty = 0.0
        for (k in i..j) {
            val x = t[k]-t[i]
            val z = y[k]-y[i]
            st += x
            sy += z
            stt += x*x
            sty += x*z
        }
        val den = m*stt-st*st
        val slope = if (den != 0.0) (m*sty-st*sy)/den else 0.0
        val icpt = (sy-slope*st)/m
        var ss = 0.0
        for (k in i..j) {
            val r = y[k]-y[i]-(slope*(t[k]-t[i])+icpt)
            ss += r*r
        }
        best = min(best, sqrt(ss/max(1, m-2)))
    }
    return if (best.isFinite()) best else .002
}

internal class Masks(val keep: BooleanArray, val borderline: BooleanArray)

// classifyPositions
internal fun Controls.classifyPositions(y: DoubleArray, blocks: Blocks): Masks {
    val minDeviation = .00025+1e-12
    val borderline = BooleanArray(y.size)
    val keep = BooleanArray(y.size) { i ->
        if (i%64 == 0) check()
        val a = max(blocks.left[i], i-HAMPEL_HALF)
        val b = min(blocks.right[i], i+HAMPEL_HALF)
        val sub = y.copyOfRange(a, b+1)
        val med = median(sub)
        val s = 1.4826*mad(sub)
        val residual = abs(y[i]-med)
        var spike = s > 0 && residual > HAMPEL_NSIGMA*s
        if (spike && residual <= minDeviation) { borderline[i] = true; spike = false }
        if (s == 0.0 && residual > minDeviation)
            spike = i > a && i < b && (a..b).none { it != i && abs(y[it]-med) > minDeviation }
        !spike
    }
    return Masks(keep, borderline)
}

// quietNoise
internal fun Controls.quietNoise(t: DoubleArray, y: DoubleArray, blocks: Blocks, masks: Masks, gaps: Gaps): Double {
    if (masks.borderline.any { it }) {
        var j = 0
        val indices = mutableListOf<Int>()
        for (i in masks.keep.indices) {
            if (i%256 == 0) check()
            if (!masks.keep[i]) continue
            if (!masks.borderline[i]) indices.add(j)
            j++
        }
        if (indices.size in 8 until t.size) {
            val times = indices.map { t[it] }.toDoubleArray()
            return estimateSigmaY(times, indices.map { y[it] }.toDoubleArray(), gaps.observationBlocks(times))
        }
    }
    return estimateSigmaY(t, y, blocks)
}
