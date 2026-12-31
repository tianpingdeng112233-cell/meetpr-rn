package com.meetpr.barpath

import kotlin.math.*

internal class Rotation(
    val radius: Int, val pts: DoubleArray, val mean: Double, val energy: Double,
    val inverse: DoubleArray, val values: DoubleArray, var angle: Double = 0.0
)

// rotationModel
internal fun rotationModel(gray: ByteArray, w: Int, h: Int, x: Double, y: Double, r: Double): Rotation? {
    val a = MASK_ASPECT
    val radius = (.75*r).toInt()
    if (x-radius < 2 || x+radius >= w-2 || y-radius < 2 || y+radius >= h-2) return null
    val pts = mutableListOf<Double>()
    val step = max(2, (radius+15)/16)
    var xx = 0.0
    var xy = 0.0
    var yy = 0.0
    var xt = 0.0
    var yt = 0.0
    var tt = 0.0
    var sum = 0.0
    var ss = 0.0
    for (j in -radius..radius step step) for (i in -radius..radius step step) {
        val u = x.pixel()+i-x
        val v = y.pixel()+j-y
        val scaled = u/a
        if (scaled*scaled+v*v > radius*radius) continue
        val k = (y.pixel()+j)*w+x.pixel()+i
        val gx = (gray.gray(k+1)-gray.gray(k-1))/2
        val gy = (gray.gray(k+w)-gray.gray(k-w))/2
        val gt = gy*u/a-gx*a*v
        val z = gray.gray(k)
        pts.addAll(listOf(u, v, z, gx, gy, gt))
        sum += z
        ss += z*z
        xx += gx*gx
        xy += gx*gy
        yy += gy*gy
        xt += gx*gt
        yt += gy*gt
        tt += gt*gt
    }
    val A = yy*tt-yt*yt
    val B = xt*yt-xy*tt
    val C = xy*yt-xt*yy
    val D = xx*tt-xt*xt
    val E = xy*xt-xx*yt
    val F = xx*yy-xy*xy
    val det = xx*A+xy*B+xt*C
    if (det <= 1e-6*xx*yy*tt) return null
    val n = pts.size/6
    return Rotation(radius, pts.toDoubleArray(), sum/n, ss-sum*sum/n,
        doubleArrayOf(A/det, B/det, C/det, D/det, E/det, F/det), DoubleArray(n))
}

// rotatedSeed
internal fun Rotation.rotatedSeed(gray: ByteArray, w: Int, h: Int, x: Double, y: Double): Match? {
    if (x-radius < 5 || x+radius >= w-5 || y-radius < 5 || y+radius >= h-5) return null
    val a = MASK_ASPECT
    var cx = x
    var cy = y
    var theta = angle
    for (iter in 0..5) {
        val c = StrictMath.cos(theta)
        val s = StrictMath.sin(theta)
        var sum = 0.0
        var ss = 0.0
        var dot = 0.0
        for (i in values.indices) {
            val k = i*6
            val u = cx+c*pts[k]-a*s*pts[k+1]
            val v = cy+s*pts[k]/a+c*pts[k+1]
            val ix = floor(u).toInt()
            val iy = floor(v).toInt()
            val p = iy*w+ix
            // interpolateGradient on Uint8
            val top = gray.gray(p)+(u-ix)*(gray.gray(p+1)-gray.gray(p))
            val bottom = gray.gray(p+w)+(u-ix)*(gray.gray(p+w+1)-gray.gray(p+w))
            val z = top+(v-iy)*(bottom-top)
            values[i] = z
            sum += z
            ss += z*z
            dot += z*(pts[k+2]-mean)
        }
        val scale = ss-sum*sum/values.size
        if (scale <= 0) return null
        val q = dot/sqrt(scale*energy)
        if (iter == 5) {
            if (q < KEEP_KEY) return null
            angle = theta
            return if (abs(theta)*radius > .5) Match(cx, cy, q) else null
        }
        val gain = sqrt(energy/scale)
        var bx = 0.0
        var by = 0.0
        var bt = 0.0
        for (i in values.indices) {
            val k = i*6
            val e = pts[k+2]-mean-gain*(values[i]-sum/values.size)
            bx += e*pts[k+3]
            by += e*pts[k+4]
            bt += e*pts[k+5]
        }
        val dx = inverse[0]*bx+inverse[1]*by+inverse[2]*bt
        val dy = inverse[1]*bx+inverse[3]*by+inverse[4]*bt
        theta += inverse[2]*bx+inverse[4]*by+inverse[5]*bt
        cx += c*dx-a*s*dy
        cy += s*dx/a+c*dy
        if (v8Hypot(cx-x, cy-y) > SEED_SEARCH) return null
    }
    return null
}
