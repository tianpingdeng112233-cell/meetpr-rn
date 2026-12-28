"""Android demo only. Open regular → Squat Day → last unchecked squat weight.
Dismiss first-time rest setup before the run. Use English or Simplified Chinese.
Run once per display/font configuration. Scrolls the keypad and taps Done.
Does not change device settings, build, install, or reset any data.
"""
import argparse
import re
import subprocess
import xml.etree.ElementTree as ET


def bounds(node):
    return tuple(map(int, re.findall(r"-?\d+", node.attrib["bounds"])))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--adb", default="adb")
    parser.add_argument("--serial", required=True)
    parser.add_argument("--demo", action="store_true", required=True, help="Confirm this is disposable demo data")
    args = parser.parse_args()

    def shell(*parts):
        return subprocess.check_output(
            [args.adb, "-s", args.serial, "exec-out", *map(str, parts)], text=True, timeout=20
        )

    def tree():
        xml = shell("uiautomator", "dump", "/dev/tty")
        root = ET.fromstring(xml[xml.index("<?xml"):xml.index("</hierarchy>") + len("</hierarchy>")])
        ids = {n.get("resource-id"): n for n in root.iter("node") if n.get("resource-id")}
        assert not {"tab-home", "home-total", "play-demo21"}.intersection(ids), "Home exposed behind training"
        return ids

    density = int(re.findall(r"\d+", shell("wm", "density"))[-1]) / 160
    width, height = map(int, re.findall(r"(\d+)x(\d+)", shell("wm", "size"))[-1])
    scale = float(shell("settings", "get", "system", "font_scale"))
    size = (round(width / density), round(height / density))
    print(f"{size}dp, fontScale={scale}")
    ids = tree()
    assert "weight_kg-5" in ids and "self-pad" in ids, "Open the last squat weight in the regular demo"
    assert ids["check-5"].get("checked") == "false", "Start on an unchecked set"
    _, top, _, bottom = bounds(ids["weight_kg-5"])
    row_top, row_end = bounds(ids["self-row-5"])[1::2]
    assert row_top <= top < bottom <= row_end <= bounds(ids["self-pad"])[1], "Edited row behind pad"
    assert row_end - row_top >= 56 * scale * density - 2, "Edited row clipped"

    # Accept a key only when its entire touch rectangle is in the pad viewport.
    labels = [(str(i),) for i in range(10)] + [
        ("Decimal point", "小数点"), ("Backspace", "退格"), ("Fill up", "一键改向上"),
        ("Fill down", "一键改向下"), ("Add set", "加一组"), ("Hide keyboard", "收起键盘"),
    ]
    keys = {label: group[0] for group in labels for label in group}
    required = {group[0] for group in labels} | {"self-pad-toggle", "pad-done", "help-rpe"}
    required.update(f"effort-preset-{i / 2:g}" for i in range(12, 21))
    missing = required.copy()
    for step in range(7):
        pad = ids["self-pad"]
        left, top, right, bottom = bounds(pad)
        done = None
        for node in pad.iter("node"):
            key = keys.get(node.get("content-desc"), node.get("resource-id"))
            if key not in required or node.get("clickable") != "true" or node.get("enabled") != "true":
                continue
            x, y, end_x, end_y = bounds(node)
            dp = 32 if key == "self-pad-toggle" else 44 if key in ("Hide keyboard", "help-rpe") or key.startswith("effort-") else 52
            if (left <= x < end_x <= right and top <= y < end_y <= bottom
                    and end_y - y >= dp * density - 2):
                missing.discard(key)
                if key == "pad-done":
                    done = ((x + end_x) // 2, (y + end_y) // 2)
        if not missing and done:
            shell("input", "tap", *done)
            after = tree()
            assert "self-pad" not in after and "finish" in after, "Done did not return to training"
            assert after["check-5"].get("checked") == "true", "Done did not commit the selected set"
            print(f"PASS: {len(required)} keys, {step} swipes, Done tapped at {done}")
            return
        if size == (393, 852) and scale == 1:
            break  # Normal reference screen must show the full pad immediately.
        x = (left + right) // 2
        inset = (bottom - top) // 4
        shell("input", "swipe", x, bottom - inset, x, top + inset, 500)
        ids = tree()
    raise AssertionError(f"Keys missing or clipped: {sorted(missing)}")


if __name__ == "__main__":
    main()
