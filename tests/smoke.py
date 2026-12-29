"""Smoke-тест: игра открывается, запускается, принимает ввод и сохраняет настройки.

Запуск локально:  pip install playwright && python -m playwright install chromium && python tests/smoke.py
"""
import pathlib
import sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
URL = (ROOT / "index.html").as_uri()


def check(cond, msg):
    print(("OK   " if cond else "FAIL ") + msg)
    if not cond:
        sys.exit(1)


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 1040, "height": 640})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

        page.goto(URL)
        page.wait_for_timeout(400)
        check(page.locator("canvas#game").count() == 1, "канвас игры есть на странице")
        check(page.locator(".touch").is_hidden(), "сенсорные кнопки скрыты на десктопе")

        page.keyboard.press("Enter")                      # старт
        page.keyboard.down("ArrowRight")
        page.wait_for_timeout(500)
        page.keyboard.up("ArrowRight")
        page.keyboard.press("Space")
        page.keyboard.down("ArrowUp")
        page.wait_for_timeout(200)
        page.keyboard.up("ArrowUp")
        page.wait_for_timeout(300)
        page.keyboard.press("Shift")
        page.keyboard.press("KeyR")
        page.wait_for_timeout(300)
        check(not errors, "ввод (старт, ходьба, удар, прыжок, рывок, ракета) без ошибок в консоли")

        page.keyboard.press("KeyM")                       # звук выкл
        stored = page.evaluate("() => localStorage.getItem('ramp.muted')")
        check(stored == "true", "клавиша M выключает звук и сохраняет настройку")
        page.reload()
        page.wait_for_timeout(300)
        label = page.locator("#btn-mute").inner_text()
        check("выкл" in label, "настройка звука переживает перезагрузку")

        page.keyboard.press("KeyM")
        page.keyboard.press("KeyC")
        check(page.evaluate("() => localStorage.getItem('ramp.calm')") == "true",
              "клавиша C включает режим меньше эффектов")
        check(not errors, "настройки без ошибок")
        browser.close()
    print("smoke: все проверки пройдены")


if __name__ == "__main__":
    main()
