#!/usr/bin/env python3
"""Обогатить catalog.json клона: категория, дата добавления (из релизов GitHub), правка названий."""
import json
import re
from datetime import datetime, timezone
from pathlib import Path

BASE = Path("/root/projects/ios-install-clone")
CAT = BASE / "catalog.json"
REL = Path("/tmp/rel.json")

CATS = {
    "banks": "Банки и финансы",
    "social": "Соцсети и мессенджеры",
    "video": "Кино и видео",
    "music": "Музыка и аудио",
    "shop": "Покупки и доставка",
    "auto": "Транспорт и авто",
    "games": "Игры",
    "vpn": "VPN и доступ",
    "edu": "Образование и книги",
    "health": "Здоровье и спорт",
    "tools": "Сервисы и утилиты",
}

MAP = {
    "alrosa-air-company": "auto", "anero": "tools", "angry-birds": "games",
    "angry-birds-pace": "games", "asphalt7": "games", "atoy": "shop",
    "batman": "games", "bfbc-2": "games", "bulutuy": "tools",
    "carmageddon": "games", "cloud-mail": "tools", "csr-racing-2": "games",
    "csr4c3": "games", "drdriving": "games", "f1-mobile": "games",
    "fieldrunners": "games", "fieldrunners2": "games", "filehub": "tools",
    "finnews": "banks", "fuelintime": "auto", "gangstar3": "games",
    "getquot": "tools", "gta-iii": "games", "gta-sa": "games",
    "happ-plus": "vpn", "haraba": "shop", "hitproxy": "vpn",
    "hot-pursuit": "games", "imanager": "banks", "incy": "tools",
    "infinity-blade": "games", "infinityblade2": "games", "infinityblade3": "games",
    "jetpack": "games", "kafario": "tools", "kingdom-rush": "games",
    "max": "social", "mobilecheck": "tools", "most-wanted": "games",
    "move-up": "health", "my-flow": "music", "nfs-shift-2": "games",
    "nfsu": "games", "notion": "tools", "ok": "social", "okko": "video",
    "online": "banks", "patrolkit": "tools", "perrygame": "games",
    "pianowave": "music", "real-racing-2": "games", "real-racing-3": "games",
    "relaxia": "health", "room-assist": "tools", "rstudio": "tools",
    "rutube": "video", "scb-notes": "tools", "shedevrus": "tools",
    "slicingdices": "games", "solar-walk": "edu", "speakaboo": "edu",
    "splitactivities": "tools", "splitactivities-sapp": "tools",
    "spotluma": "tools", "stick-tennis": "games", "streisand": "vpn",
    "teboil": "auto", "texas-poker-holdem": "games", "tropa": "health",
    "v2raytun": "vpn", "virtuatennis": "games", "vk": "social",
    "vk-music": "music", "vk-video": "video", "wheresmywater": "games",
    "wheresmywater2": "games", "world-of-goo": "games", "yaqin": "social",
    "zoodelivery": "shop", "avito": "shop", "avk-gid": "banks",
    "avtoteka": "auto", "ak-bars-bank": "banks", "alfa-bank": "banks",
    "afina-byudzhet": "banks", "bak-bonus": "shop", "bakhetle": "shop",
    "bez-nalichnykh": "banks", "vkusnyashka": "shop", "vo-dvore": "social",
    "do-vershiny": "games", "dom-yogi": "health", "zdorove": "health",
    "kalendar-umnyy-pomoshchnik": "tools", "karta-zhitelya": "tools",
    "kinodom": "video", "legko": "tools", "lukoyl": "auto",
    "luna": "vpn", "luchshe-onlayn": "tools", "lyubov-i-gusi": "games",
    "mobio": "tools", "moy-nts": "tools", "mts-investitsii": "banks",
    "novikombank-logistin": "banks", "pochta-mail-ru": "tools",
    "sirius": "tools", "siyanie": "tools", "strelka-poekhali": "auto",
    "tinkoff": "banks", "uchim-slova": "edu", "uchim-slova-main": "edu",
    "yumoney": "banks", "yumoney-oney": "banks", "yula": "shop",
    "yandeks-bank": "banks", "yandeks-sim": "tools",
}

RENAME = {
    "drdriving": "Dr. Driving",
    "gangstar3": "Gangstar 3",
    "infinityblade2": "Infinity Blade II",
    "infinityblade3": "Infinity Blade III",
    "fieldrunners2": "Fieldrunners 2",
    "wheresmywater": "Where's My Water?",
    "wheresmywater2": "Where's My Water? 2",
    "asphalt7": "Asphalt 7: Heat",
    "bfbc-2": "Battlefield: Bad Company 2",
    "nfsu": "NFS: Underground",
    "nfs-shift-2": "NFS: Shift 2",
    "hot-pursuit": "NFS: Hot Pursuit",
    "most-wanted": "NFS: Most Wanted",
    "gta-sa": "GTA: San Andreas",
    "bulutuy": "Сбер Умный дом (Bulutuy)",
    "my-flow": "СберЗвук (My Flow)",
    "moy-nts": "Дом.ру (Мой NTS)",
    "avk-gid": "Металлинвестбанк (АВК Гид)",
    "tinkoff": "Т-Банк (Тинькофф)",
}


def main():
    apps = json.loads(CAT.read_text())
    rel = {r["tagName"]: (r.get("publishedAt") or r["createdAt"]) for r in json.loads(REL.read_text())}
    missing = []
    for a in apps:
        slug, ver = a["slug"], a.get("version", "")
        iso = rel.get("%s-%s" % (slug, ver))
        if not iso:
            cands = [(t, d) for t, d in rel.items() if t.startswith(slug + "-")]
            iso = max(cands, key=lambda x: x[1])[1] if cands else None
        if not iso:
            missing.append(slug)
        a["addedAt"] = (iso or "")[:10]
        cat = MAP.get(slug)
        if not cat:
            missing.append(slug + " (нет категории)")
            cat = "tools"
        a["category"] = cat
        a["categoryTitle"] = CATS[cat]
        if slug in RENAME:
            a["name"] = RENAME[slug]
        a["searchTags"] = "_".join(filter(None, [a.get("searchTags", ""), cat]))
    apps.sort(key=lambda e: e["name"].lower())
    CAT.write_text(json.dumps(apps, ensure_ascii=False, indent=1))
    now = datetime.now(timezone.utc).date()
    recent = [a for a in apps if a["addedAt"] and (now - datetime.strptime(a["addedAt"], "%Y-%m-%d").date()).days <= 30]
    print("записей:", len(apps), "| за последние 30 дней:", len(recent))
    print("без даты/категории:", missing or "нет")
    from collections import Counter
    for k, v in Counter(a["categoryTitle"] for a in apps).most_common():
        print("  %-26s %d" % (k, v))


if __name__ == "__main__":
    main()