#!/usr/bin/env python3
"""Collect MegaMart HOT 세일 (https://www.megamart.com/hotsale) products.

The page loads its product list from MegaMart's exhibition search API:

    GET /api/search/exhibition?exhbnId=<id>&cornType=hotsale&...

This collector reads the exhibition id from the public page HTML, pages
through every product (the list is ~600 items), normalizes each product to a
100g / 100ml / 1개 unit price, and writes:

    data/hotsale_latest.json      newest snapshot (consumed by the site build)
    history/hotsale_prices.csv    daily cumulative rows (date + product_code)

Coupang comparison prices are not invented here.  They live in a separate,
manually verified file (`data/hotsale_coupang.json`) because Coupang blocks
automated requests from this environment; items without a verified entry are
shown as "쿠팡 비교 대기" by the dashboard.
"""

from __future__ import annotations

import argparse
import csv
import json
import logging
import os
import re
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib import parse, request

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
HISTORY_DIR = ROOT / "history"
LATEST_PATH = DATA_DIR / "hotsale_latest.json"
HISTORY_PATH = HISTORY_DIR / "hotsale_prices.csv"
PAGE_URL = "https://www.megamart.com/hotsale"
API_URL = "https://www.megamart.com/api/search/exhibition"
PRODUCT_URL = "https://www.megamart.com/product/{code}"
IMAGE_BASE = "https://static.megamart.com"
KST = timezone(timedelta(hours=9))
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120 Safari/537.36"
)
ROWS_PER_PAGE = 100

HISTORY_FIELDS = (
    "date",
    "product_code",
    "product_name",
    "category",
    "price",
    "regular_price",
    "discount_rate",
    "unit",
    "unit_kind",
    "unit_qty",
    "unit_price",
    "unit_label",
    "unit_price_10",
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

# Category order follows the HOT 세일 page tabs (exhibition category ids).
CATEGORY_ORDER = [
    ("14", "정육/계란"),
    ("15", "수산/건어물"),
    ("11", "과일"),
    ("12", "채소"),
    ("17", "우유/유제품/유아식"),
    ("16", "간편식/밀키트/샐러드"),
    ("18", "김치/두부/햄/반찬"),
    ("21", "라면/즉석식품/통조림"),
    ("13", "쌀/잡곡"),
    ("20", "과자/시리얼/캔디"),
    ("19", "물/커피/음료"),
    ("22", "가루/오일/장/조미료"),
    ("23", "건강식품"),
    ("31", "헤어/바디/구강케어"),
    ("32", "화장지/물티슈/위생용품"),
    ("33", "세제/세탁/청소/욕실용품"),
    ("34", "주방용품"),
    ("36", "문구/사무/생활용품"),
    ("37", "완구/취미/레저/자동차"),
    ("39", "베이비/키즈"),
]
CATEGORY_NAME_BY_ID = dict(CATEGORY_ORDER)

COUNT_UNITS = ("마리", "구", "개입", "매", "입", "봉", "팩", "병", "캔", "장", "롤", "권", "포", "개", "박스")
# Korean unit words that count as a single "one item" unit label.
COUNT_LABEL = {
    "마리": "마리",
    "구": "구",
    "매": "매",
    "개입": "개",
    "입": "개",
    "개": "개",
    "봉": "봉",
    "팩": "팩",
    "병": "병",
    "캔": "캔",
    "장": "장",
    "롤": "롤",
    "권": "권",
    "포": "포",
    "박스": "박스",
}


def today_kst() -> str:
    return datetime.now(KST).strftime("%Y-%m-%d")


def now_kst_iso() -> str:
    return datetime.now(KST).isoformat(timespec="seconds")


def _to_int(value) -> int | None:
    digits = re.sub(r"[^0-9]", "", str(value or ""))
    return int(digits) if digits else None


def _to_float(value) -> float:
    try:
        return float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        return 0.0


def parse_quantity(text: str) -> tuple[str, float, str] | None:
    """Parse a weight / volume / count quantity from MegaMart's gage or name.

    Returns (kind, qty, label) where kind is 'weight' (grams), 'volume' (ml)
    or 'count' (pieces).  Compound packs such as "900ml*2" or "500g+500g"
    are summed because the price covers the whole bundle.
    """
    if not text:
        return None
    value = str(text).replace("\u00a0", " ").strip()
    lowered = value.lower()

    # Compound expression: 900ml*2 / 500g x 2 / 500g+500g
    compound = re.search(
        r"(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ℓ)\s*(?:[*x×]\s*(\d+)|(?:\s*\+\s*(\d+(?:\.\d+)?)\s*(?:kg|g|ml|l|ℓ)))",
        lowered,
    )
    if compound:
        unit = compound.group(2)
        base = _to_float(compound.group(1))
        if unit in ("kg", "g"):
            kind = "weight"
            base *= 1000 if unit == "kg" else 1
        else:
            kind = "volume"
            base *= 1000 if unit in ("l", "ℓ") else 1
        if compound.group(3):
            qty = base * int(compound.group(3))
        else:
            qty = base + parse_quantity(compound.group(4) + unit)[1]
        return kind, qty, ("g" if kind == "weight" else "ml")

    # Multiple components with more than two terms: sum all "500g" pieces.
    parts = re.findall(r"(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ℓ)", lowered)
    if len(parts) >= 2 and ("+" in lowered or "*" in lowered or "x" in lowered or "×" in lowered):
        first_unit = parts[0][1]
        kind = "weight" if first_unit in ("kg", "g") else "volume"
        total = 0.0
        for number, unit in parts:
            if (kind == "weight" and unit not in ("kg", "g")) or (kind == "volume" and unit not in ("ml", "l", "ℓ")):
                continue
            amount = _to_float(number)
            if unit == "kg":
                amount *= 1000
            elif unit in ("l", "ℓ"):
                amount *= 1000
            total += amount
        if total > 0:
            return kind, total, ("g" if kind == "weight" else "ml")

    # "2.2g/10매" — the package is sold as 10 sheets and lists the total sheet
    # weight; the sheet count is the comparable unit.
    sheet_pack = re.search(r"(?:kg|g|ml|l)\s*/\s*(\d+)\s*(매|장|입|마리|구)", value)
    if sheet_pack:
        return "count", float(int(sheet_pack.group(1))), COUNT_LABEL.get(sheet_pack.group(2), sheet_pack.group(2))

    single = re.search(r"(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ℓ)(?![a-z])", lowered)
    if single:
        number, unit = _to_float(single.group(1)), single.group(2)
        if unit in ("kg", "g"):
            return "weight", number * (1000 if unit == "kg" else 1), "g"
        return "volume", number * (1000 if unit in ("l", "ℓ") else 1), "ml"

    # "30mX30롤" — the roll count wins over the sheet length.
    roll_pack = re.search(r"\d+(?:\.\d+)?\s*(?:m|cm|mm)\s*[*x×]\s*(\d+)\s*(롤|장|매|개)", value, flags=re.IGNORECASE)
    if roll_pack:
        return "count", float(int(roll_pack.group(1))), COUNT_LABEL.get(roll_pack.group(2), roll_pack.group(2))

    # "200매*3입" / "60매*6입" — the price covers every piece in the bundle.
    count_pack = re.search(
        r"(\d+)\s*(" + "|".join(COUNT_UNITS) + r")\s*[*x×]\s*(\d+)\s*(?:입|개|팩|봉|롤|장|매|병|캔)?",
        value,
    )
    if count_pack:
        qty = int(count_pack.group(1)) * int(count_pack.group(3))
        return "count", float(qty), COUNT_LABEL.get(count_pack.group(2), count_pack.group(2))

    # "1코(4미)" — a box/link holding four fish.
    link_count = re.search(r"\d+\s*코\(\s*(\d+)\s*미\)", value)
    if link_count:
        return "count", float(int(link_count.group(1))), "마리"

    count = re.search(r"(\d+)\s*(" + "|".join(COUNT_UNITS) + r")", value)
    if count:
        return "count", float(int(count.group(1))), COUNT_LABEL.get(count.group(2), count.group(2))
    return None


def unit_price_payload(price: int, gage: str, name: str) -> dict:
    """Compute comparable unit prices from the gage (preferred) or product name."""
    gage_clean = re.sub(r"\s+", " ", str(gage or "")).strip()
    parsed = parse_quantity(gage_clean)
    source = "gage"
    if not parsed or (parsed[0] == "count" and parsed[1] <= 1 and gage_clean in ("개", "팩", "봉")):
        name_parsed = parse_quantity(name)
        if name_parsed:
            parsed = name_parsed
            source = "name"

    payload = {
        "unit": gage_clean or None,
        "unitKind": "unknown",
        "unitQty": None,
        "unitPrice": None,
        "unitPrice10": None,
        "unitLabel": None,
        "unitSource": None,
    }
    if not parsed:
        return payload

    kind, qty, suffix = parsed
    if qty <= 0:
        return payload

    if kind == "weight":
        per100 = round(price * 100 / qty)
        per10 = round(price * 10 / qty, 1)
        payload.update({
            "unitKind": "weight",
            "unitQty": round(qty, 2),
            "unitPrice": per100,
            "unitPrice10": per10,
            "unitLabel": "100g당",
            "unitSource": source,
        })
    elif kind == "volume":
        per100 = round(price * 100 / qty)
        per10 = round(price * 10 / qty, 1)
        payload.update({
            "unitKind": "volume",
            "unitQty": round(qty, 2),
            "unitPrice": per100,
            "unitPrice10": per10,
            "unitLabel": "100ml당",
            "unitSource": source,
        })
    elif kind == "count" and qty >= 2:
        payload.update({
            "unitKind": "count",
            "unitQty": int(qty),
            "unitPrice": round(price / qty),
            "unitPrice10": None,
            "unitLabel": f"1{suffix}당",
            "unitSource": source,
        })
    return payload


def _format_event_date(raw: str | None) -> str | None:
    if not raw or len(str(raw)) < 8:
        return None
    text = str(raw)
    return f"{text[0:4]}-{text[4:6]}-{text[6:8]}"


def build_product(doc: dict, *, rank: int, collected_date: str) -> dict | None:
    code = str(doc.get("PRODUCT_CODE") or "").strip()
    name = re.sub(r"\s+", " ", str(doc.get("PRODUCT_NAME") or "")).strip()
    if not code or not name:
        return None
    price = _to_int(doc.get("DISCOUNT_PRICE")) or _to_int(doc.get("ORG_SALE_PRICE"))
    if not price:
        return None
    regular = _to_int(doc.get("ORG_SALE_PRICE")) or price
    rate = _to_int(doc.get("DISCOUNT_RATE"))
    if rate is None and regular > price:
        rate = round((1 - price / regular) * 100)
    gage = str(doc.get("PRODUCT_GAGE") or "").strip()
    units = unit_price_payload(price, gage, name)
    category_id = str(doc.get("EXHBN_CATE_ID") or "").strip()
    category = CATEGORY_NAME_BY_ID.get(category_id) or str(doc.get("CATE_NM") or "기타").strip()
    image_path = str(doc.get("IMG_PC") or doc.get("IMG_MOB") or "").strip()
    image = f"{IMAGE_BASE}{image_path}" if image_path.startswith("/") else (image_path or None)
    return {
        "productCode": code,
        "name": name,
        "category": category,
        "categoryId": category_id,
        "categoryPath": re.sub(r"\s+>\s+", " > ", str(doc.get("CATNM_KO") or "").strip().split("\t")[-1].strip()),
        "price": price,
        "regularPrice": regular,
        "discountRate": rate or 0,
        "saving": max(0, regular - price),
        "unit": units["unit"],
        "unitKind": units["unitKind"],
        "unitQty": units["unitQty"],
        "unitPrice": units["unitPrice"],
        "unitPrice10": units["unitPrice10"],
        "unitLabel": units["unitLabel"],
        "unitSource": units["unitSource"],
        "origin": re.sub(r"\s+", " ", str(doc.get("MANUFACTURER_NAME") or "")).strip() or None,
        "brand": re.sub(r"\s+", " ", str(doc.get("MAKER_NAME") or "")).strip() or None,
        "image": image,
        "url": PRODUCT_URL.format(code=code),
        "rank": rank,
        "eventStart": _format_event_date(doc.get("EXHBN_START_DT")),
        "eventEnd": _format_event_date(doc.get("EXHBN_END_DT")),
        "eventName": str(doc.get("EXHBN_NM") or "").strip() or None,
        "collectedDate": collected_date,
    }


def fetch_text(url: str, timeout: int = 30) -> str:
    req = request.Request(url, headers={"User-Agent": USER_AGENT, "Referer": PAGE_URL})
    with request.urlopen(req, timeout=timeout) as response:
        return response.read().decode("utf-8", errors="replace")


def fetch_json(url: str, timeout: int = 30) -> dict:
    req = request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Referer": PAGE_URL,
            "Accept": "application/json",
        },
    )
    with request.urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def discover_exhibition_id() -> str:
    override = os.getenv("HOTSALE_EXHIBITION_ID", "").strip()
    if override:
        return override
    html = fetch_text(PAGE_URL)
    match = re.search(r"var\s+dataExhbnId\s*=\s*['\"](\d+)['\"]", html)
    if not match:
        raise RuntimeError("dataExhbnId not found on megamart.com/hotsale")
    return match.group(1)


def fetch_documents(exhibition_id: str) -> list[dict]:
    docs: list[dict] = []
    seen: set[str] = set()
    page = 1
    total_pages = 1
    while page <= total_pages:
        query = parse.urlencode({
            "exhbnCateId": "",
            "sort": "recommend",
            "exhbnId": exhibition_id,
            "rowsPerPage": str(ROWS_PER_PAGE),
            "prFirstComeFlag": "",
            "cornType": "hotsale",
            "pageNumber": str(page),
            "facetYn": "Y",
        })
        payload = fetch_json(f"{API_URL}?{query}")
        response = (payload.get("data") or {}).get("response") or {}
        page_docs = response.get("docs") or []
        num_found = int(response.get("numFound") or 0)
        if page == 1:
            total_pages = max(1, (num_found + ROWS_PER_PAGE - 1) // ROWS_PER_PAGE)
            logging.info("HOT 세일 exhibition %s: %d products (%d pages)", exhibition_id, num_found, total_pages)
        for doc in page_docs:
            code = str(doc.get("PRODUCT_CODE") or "").strip()
            if code and code not in seen:
                seen.add(code)
                docs.append(doc)
        if not page_docs:
            break
        page += 1
        time.sleep(0.4)
    return docs


def load_history() -> dict[tuple[str, str], dict]:
    if not HISTORY_PATH.exists():
        return {}
    rows: dict[tuple[str, str], dict] = {}
    with HISTORY_PATH.open(encoding="utf-8", newline="") as file:
        reader = csv.DictReader(file)
        for row in reader:
            date = str(row.get("date") or "").strip()
            code = str(row.get("product_code") or "").strip()
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date) or not code:
                continue
            rows[(date, code)] = {field: str(row.get(field) or "") for field in HISTORY_FIELDS}
    return rows


def write_history(rows: dict[tuple[str, str], dict]) -> None:
    HISTORY_DIR.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="", dir=HISTORY_DIR, delete=False) as temp:
        writer = csv.DictWriter(temp, fieldnames=HISTORY_FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(sorted(rows.values(), key=lambda row: (row["date"], row["product_code"])))
        temp_path = Path(temp.name)
    temp_path.replace(HISTORY_PATH)


def upsert_history(products: list[dict], date: str) -> int:
    rows = load_history()
    added = 0
    for product in products:
        key = (date, product["productCode"])
        row = {
            "date": date,
            "product_code": product["productCode"],
            "product_name": product["name"],
            "category": product["category"],
            "price": str(product["price"]),
            "regular_price": str(product["regularPrice"]),
            "discount_rate": str(product["discountRate"]),
            "unit": product["unit"] or "",
            "unit_kind": product["unitKind"],
            "unit_qty": "" if product["unitQty"] is None else str(product["unitQty"]),
            "unit_price": "" if product["unitPrice"] is None else str(product["unitPrice"]),
            "unit_label": product["unitLabel"] or "",
            "unit_price_10": "" if product["unitPrice10"] is None else str(product["unitPrice10"]),
        }
        if key not in rows:
            added += 1
        rows[key] = row
    write_history(rows)
    return added


def write_latest(products: list[dict], *, exhibition_id: str, collected_date: str, docs: list[dict]) -> None:
    DATA_DIR.mkdir(exist_ok=True)
    sample = docs[0] if docs else {}
    category_counts: dict[str, int] = {}
    for product in products:
        category_counts[product["category"]] = category_counts.get(product["category"], 0) + 1
    ordered_categories = [name for _, name in CATEGORY_ORDER if category_counts.get(name)]
    for name in category_counts:
        if name not in ordered_categories:
            ordered_categories.append(name)
    payload = {
        "source": PAGE_URL,
        "exhibitionId": exhibition_id,
        "exhibitionName": sample.get("EXHBN_NM") or None,
        "eventStart": _format_event_date(sample.get("EXHBN_START_DT")),
        "eventEnd": _format_event_date(sample.get("EXHBN_END_DT")),
        "collectedAt": now_kst_iso(),
        "collectedDate": collected_date,
        "total": len(products),
        "categories": [{"name": name, "count": category_counts[name]} for name in ordered_categories],
        "products": products,
    }
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=DATA_DIR, delete=False) as temp:
        json.dump(payload, temp, ensure_ascii=False, indent=2)
        temp.write("\n")
        temp_path = Path(temp.name)
    temp_path.replace(LATEST_PATH)


def collect(date: str | None = None, *, dry_run: bool = False) -> dict:
    collected_date = date or today_kst()
    exhibition_id = discover_exhibition_id()
    docs = fetch_documents(exhibition_id)
    products = []
    for index, doc in enumerate(docs, start=1):
        product = build_product(doc, rank=index, collected_date=collected_date)
        if product:
            products.append(product)
    if not products:
        raise RuntimeError("No HOT 세일 products were collected; data was left unchanged.")
    if dry_run:
        logging.info("Dry run: %d products parsed, nothing written", len(products))
        return {"total": len(products), "products": products}
    added = upsert_history(products, collected_date)
    write_latest(products, exhibition_id=exhibition_id, collected_date=collected_date, docs=docs)
    logging.info("HOT 세일 saved: %d products (history +%d new rows for %s)", len(products), added, collected_date)
    return {"total": len(products), "added": added, "collectedDate": collected_date}


def main() -> int:
    parser = argparse.ArgumentParser(description="Collect MegaMart HOT 세일 prices")
    parser.add_argument("--date", help="Override collection date (YYYY-MM-DD, KST)")
    parser.add_argument("--dry-run", action="store_true", help="Parse only; do not write files")
    args = parser.parse_args()
    try:
        collect(args.date, dry_run=args.dry_run)
        return 0
    except Exception as error:  # Keep failures visible to the workflow log.
        logging.exception("HOT 세일 collection failed: %s", error)
        return 1


if __name__ == "__main__":
    sys.exit(main())
