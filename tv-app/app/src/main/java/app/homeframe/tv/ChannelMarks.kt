package app.homeframe.tv

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import coil.compose.AsyncImage

/** A channel's color pair: the tile's two ends, from its hue (ChannelArt.hue). */
fun channelColors(hue: Float): Pair<Color, Color> =
    Color.hsl(hue, .52f, .40f) to Color.hsl((hue + 28f) % 360f, .58f, .22f)

/**
 * A channel's mark: its logo (Tunarr's icon, or the station's from SiliconDust's guide) on a
 * light tile, as logos are drawn to be seen; else a tile in a color of its own with a drawn sign
 * for what it shows, or its initials ([ChannelArt]). The logo is fetched once (Coil's caches);
 * the tile shows until it has loaded, and stays when it fails. The demo house draws its own.
 */
@Composable
fun ChannelMark(c: LiveTv.Channel, size: Dp, modifier: Modifier = Modifier) {
    val ctx = LocalContext.current
    val logo = c.logo.takeIf { it.isNotBlank() && !Demo.active }
    var loaded by remember(logo) { mutableStateOf(false) }
    val kind = remember(c.name, c.group) { ChannelArt.kindOf(c.name, c.group) }
    val shape = RoundedCornerShape(size * .22f)
    Box(modifier.size(size).clip(shape), contentAlignment = Alignment.Center) {
        if (!loaded) ChannelTile(c, kind, size)
        if (logo != null) Box(Modifier.fillMaxSize().then(if (loaded) Modifier.background(Color(0xFFF4F5F7)) else Modifier)) {
            AsyncImage(model = Images.cover(ctx, PlexSource.url(logo)), contentDescription = null,
                modifier = Modifier.fillMaxSize().padding(size * .12f), contentScale = ContentScale.Fit,
                onSuccess = { loaded = true }, onError = { loaded = false })
        }
    }
}

@Composable
private fun ChannelTile(c: LiveTv.Channel, kind: String?, size: Dp) {
    val hue = remember(c.name, kind) { ChannelArt.hue(c.name, kind) }
    val (light, deep) = remember(hue) { channelColors(hue) }
    Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(light, deep))), contentAlignment = Alignment.Center) {
        // a soft shine across the top, as a printed badge has
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color.White.copy(alpha = .14f), .5f to Color.Transparent)))
        if (kind != null) ChannelGlyph(kind, Color.White.copy(alpha = .94f), size * .56f)
        else {
            val letters = ChannelArt.letters(c.name, c.number)
            Text(letters, style = TextStyle(fontFamily = LocalLook.current.display, fontWeight = FontWeight.SemiBold,
                color = Color.White.copy(alpha = .95f), fontSize = (size.value * (when { letters.length > 3 -> .24f; letters.length > 2 -> .28f; else -> .36f })).sp,
                letterSpacing = (size.value * .01f).sp), maxLines = 1)
        }
    }
}

/** The drawn signs, one color, line-drawn like the app's other marks (AppMarks, QuickIcon). */
@Composable
fun ChannelGlyph(kind: String, color: Color, size: Dp) {
    Canvas(Modifier.size(size)) {
        val s = this.size.minDimension
        val st = Stroke(s * .085f, cap = StrokeCap.Round, join = StrokeJoin.Round)
        fun line(a: Offset, b: Offset) = drawLine(color, a, b, st.width, StrokeCap.Round)
        fun p(x: Float, y: Float) = Offset(s * x, s * y)
        when (kind) {
            "comedy" -> {
                drawCircle(color, s * .4f, p(.5f, .5f), style = st)
                drawCircle(color, s * .055f, p(.36f, .4f)); drawCircle(color, s * .055f, p(.64f, .4f))
                drawArc(color, 20f, 140f, false, p(.28f, .3f), Size(s * .44f, s * .4f), style = st)
            }
            "drama" -> {
                drawCircle(color, s * .4f, p(.5f, .5f), style = st)
                drawCircle(color, s * .055f, p(.36f, .42f)); drawCircle(color, s * .055f, p(.64f, .42f))
                drawArc(color, 200f, 140f, false, p(.3f, .62f), Size(s * .4f, s * .3f), style = st)
            }
            "action" -> drawPath(Path().apply {
                moveTo(s * .58f, s * .06f); lineTo(s * .22f, s * .56f); lineTo(s * .47f, s * .56f)
                lineTo(s * .4f, s * .94f); lineTo(s * .78f, s * .42f); lineTo(s * .53f, s * .42f); close()
            }, color)
            "family" -> {
                drawPath(Path().apply { moveTo(s * .12f, s * .48f); lineTo(s * .5f, s * .14f); lineTo(s * .88f, s * .48f) }, color, style = st)
                drawPath(Path().apply { moveTo(s * .22f, s * .42f); lineTo(s * .22f, s * .86f); lineTo(s * .78f, s * .86f); lineTo(s * .78f, s * .42f) },
                    color, style = st)
                heart(color, p(.5f, .6f), s * .2f)
            }
            "scifi" -> {
                drawCircle(color, s * .24f, p(.5f, .5f))
                rotate(-22f, p(.5f, .5f)) { drawOval(color, p(.06f, .38f), Size(s * .88f, s * .24f), style = Stroke(s * .07f)) }
                drawCircle(color, s * .04f, p(.84f, .16f)); drawCircle(color, s * .03f, p(.16f, .86f))
            }
            "mystery" -> {
                drawCircle(color, s * .26f, p(.42f, .42f), style = st)
                line(p(.61f, .61f), p(.86f, .86f))
            }
            "horror" -> {
                val moon = Path().apply { addOval(androidx.compose.ui.geometry.Rect(p(.14f, .12f), Size(s * .7f, s * .7f))) }
                val bite = Path().apply { addOval(androidx.compose.ui.geometry.Rect(p(.32f, .02f), Size(s * .66f, s * .66f))) }
                drawPath(Path().apply { op(moon, bite, PathOperation.Difference) }, color)
                drawCircle(color, s * .035f, p(.78f, .74f)); drawCircle(color, s * .025f, p(.9f, .56f))
            }
            "kids" -> star(color, p(.5f, .53f), s * .44f, s * .19f)
            "sports" -> {
                drawCircle(color, s * .4f, p(.5f, .5f), style = st)
                drawArc(color, -60f, 120f, false, p(-.08f, .18f), Size(s * .64f, s * .64f), style = st)
                drawArc(color, 120f, 120f, false, p(.44f, .18f), Size(s * .64f, s * .64f), style = st)
            }
            "news" -> {
                drawRoundRect(color, p(.14f, .18f), Size(s * .72f, s * .64f), CornerRadius(s * .08f), style = st)
                drawRect(color, p(.26f, .3f), Size(s * .2f, s * .18f))
                line(p(.56f, .33f), p(.74f, .33f)); line(p(.56f, .45f), p(.74f, .45f)); line(p(.26f, .62f), p(.74f, .62f))
            }
            "music" -> {
                drawCircle(color, s * .12f, p(.3f, .76f)); drawCircle(color, s * .12f, p(.72f, .66f))
                line(p(.4f, .74f), p(.4f, .2f)); line(p(.82f, .64f), p(.82f, .12f)); line(p(.4f, .2f), p(.82f, .12f))
            }
            "nature" -> {
                drawPath(Path().apply {
                    moveTo(s * .2f, s * .82f); cubicTo(s * .1f, s * .4f, s * .44f, s * .14f, s * .86f, s * .14f)
                    cubicTo(s * .86f, s * .56f, s * .6f, s * .86f, s * .2f, s * .82f); close()
                }, color, style = st)
                line(p(.2f, .82f), p(.62f, .4f))
            }
            "film" -> {
                drawRoundRect(color, p(.12f, .38f), Size(s * .76f, s * .48f), CornerRadius(s * .06f), style = st)
                drawPath(Path().apply { moveTo(s * .12f, s * .3f); lineTo(s * .8f, s * .12f) }, color, style = st)
                line(p(.32f, .25f), p(.4f, .36f)); line(p(.54f, .19f), p(.62f, .3f))
                drawPath(Path().apply { moveTo(s * .44f, s * .52f); lineTo(s * .62f, s * .62f); lineTo(s * .44f, s * .72f); close() }, color)
            }
            "tv" -> {
                drawRoundRect(color, p(.1f, .3f), Size(s * .8f, s * .56f), CornerRadius(s * .1f), style = st)
                line(p(.36f, .1f), p(.5f, .28f)); line(p(.66f, .1f), p(.5f, .28f))
            }
            else -> drawCircle(color, s * .2f, p(.5f, .5f))
        }
    }
}

private fun DrawScope.star(color: Color, c: Offset, outer: Float, inner: Float) {
    val path = Path()
    for (i in 0 until 10) {
        val r = if (i % 2 == 0) outer else inner
        val a = Math.toRadians(-90.0 + i * 36.0)
        val x = c.x + (r * Math.cos(a)).toFloat(); val y = c.y + (r * Math.sin(a)).toFloat()
        if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
    }
    path.close()
    drawPath(path, color)
}

private fun DrawScope.heart(color: Color, c: Offset, w: Float) {
    drawPath(Path().apply {
        moveTo(c.x, c.y + w * .45f)
        cubicTo(c.x - w * .9f, c.y - w * .1f, c.x - w * .4f, c.y - w * .75f, c.x, c.y - w * .3f)
        cubicTo(c.x + w * .4f, c.y - w * .75f, c.x + w * .9f, c.y - w * .1f, c.x, c.y + w * .45f)
        close()
    }, color)
}
