package com.meetpr.barpath

import kotlin.math.PI
import org.junit.Assert.*
import org.junit.Test

class NumericTest {
    @Test fun hypotMatchesNodeBits() {
        // Node 25.9.0, Buffer.writeDoubleBE(Math.hypot(x, y)).
        fun check(x: Double, y: Double, bits: Long) =
            assertEquals("hypot($x, $y)", bits, v8Hypot(x, y).toRawBits())

        check(6.0/32, 5.0/32, 0x3fcf3db2174e746aL)
        assertEquals(0x4009f3db2174e747L, (3+v8Hypot(6.0/32, 5.0/32)).toRawBits())
        check(3.0, 3.0, 0x4010f876ccdf6cdaL)
        val radius = 128*.2983106733130747
        assertTrue(v8Hypot(3.0, 3.0) > radius/9)
        check(-5.0, 12.0, 0x402a000000000000L)
        check(1e308, 1e308, 0x7fe92c80954c51f5L)
        check(1e-300, -2e-300, 0x01b7f5ac55394354L)
        check(Double.MIN_VALUE, Double.MIN_VALUE, 1L)
        check(0.0, -0.0, 0L)
        check(-4.0, 0.0, 0x4010000000000000L)
        check(Double.NaN, Double.NEGATIVE_INFINITY, 0x7ff0000000000000L)
        check(Double.POSITIVE_INFINITY, Double.NaN, 0x7ff0000000000000L)
        check(Double.NaN, 0.0, 0x7ff8000000000000L)
        check(0.0, Double.NaN, 0x7ff8000000000000L)
    }

    @Test fun directionsMatchStrictMathExceptNodeCosineAtIndexEight() {
        for ((size, table) in listOf(64 to suggestionDirections, 96 to rimDirections)) {
            assertEquals(size, table.size)
            for ((i, pair) in table.withIndex()) {
                val angle = 2*PI*(i+.5)/size
                val cosine = StrictMath.cos(angle)
                // Node 25.9.0 rounds this one entry one ULP below StrictMath on JDK 21.
                if (size == 64 && i == 8) {
                    assertEquals(0.6715589548470183.toRawBits(), pair.first.toRawBits())
                    assertEquals(cosine.toRawBits()-1, pair.first.toRawBits())
                } else assertEquals("$size cos[$i]", cosine.toRawBits(), pair.first.toRawBits())
                assertEquals("$size sin[$i]", StrictMath.sin(angle).toRawBits(), pair.second.toRawBits())
            }
        }
    }
}
