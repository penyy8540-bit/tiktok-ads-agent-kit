#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Parse a TikTok Seller Center ORDER export (xlsx/csv) into JSON.

用途：卖家中心「订单」页 → 导出，得到带「联盟达人 / 达人佣金」信息的表。
本脚本自动识别列名（中英文都支持），输出每单的佣金与广告费，用于给订单打
「达人订单 / 广告订单」标记（实时，不用等结算）。

用法: python parse-order-export.py <xlsx-or-csv> <out.json>

输出: {"ok": true, "rows": [{"orderId","affiliateCommission","adFee","affiliateText"}],
       "columns": {...检测到的列...}, "total": N}
"""
import csv
import json
import os
import re
import sys

ORDER_ID_PATTERNS = [
    r"订单\s*id", r"order\s*id", r"订单编号", r"order\s*number",
]
AFFILIATE_PATTERNS = [
    r"达人佣金", r"联盟佣金", r"affiliate\s*commission", r"达人\s*佣金",
    r"佣金", r"commission",
]
AD_PATTERNS = [
    r"gmv\s*max", r"广告费", r"广告消耗", r"ad\s*fee", r"广告.*佣金",
]
AFFILIATE_TEXT_PATTERNS = [
    r"联盟达人", r"达人类型", r"订单来源", r"渠道", r"来源",
]

def norm(value):
    return re.sub(r"\s+", "", str(value or "")).lower()

def match_any(text, patterns):
    value = norm(text)
    for pattern in patterns:
        if re.search(pattern, value):
            return True
    return False

def to_number(value):
    if value is None:
        return 0.0
    text = str(value).strip().replace(",", "").replace("£", "").replace("$", "").replace("€", "")
    text = re.sub(r"[^\d.\-]", "", text)
    if not text or text in ("-", "."):
        return 0.0
    try:
        return float(text)
    except ValueError:
        return 0.0

def read_rows(path):
    """返回二维数组（每行是字符串列表）"""
    lower = path.lower()
    if lower.endswith(".csv") or lower.endswith(".txt"):
        for encoding in ("utf-8-sig", "utf-8", "gbk", "utf-16"):
            try:
                with open(path, "r", encoding=encoding, newline="") as handle:
                    return [row for row in csv.reader(handle)]
            except (UnicodeDecodeError, UnicodeError):
                continue
        raise SystemExit("无法识别 CSV 编码")
    # xlsx
    import openpyxl
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    sheet = workbook.active
    rows = []
    for row in sheet.iter_rows(values_only=True):
        rows.append(["" if cell is None else str(cell) for cell in row])
    workbook.close()
    return rows

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "缺少文件参数"}))
        return 1
    source = sys.argv[1]
    if not os.path.exists(source):
        print(json.dumps({"ok": False, "error": "文件不存在: " + source}))
        return 1

    rows = read_rows(source)

    # 找表头行：包含「订单ID / order id」的那一行
    header_index = -1
    for index, row in enumerate(rows[:30]):
        if any(match_any(cell, ORDER_ID_PATTERNS) for cell in row):
            header_index = index
            break
    if header_index < 0:
        print(json.dumps({"ok": False, "error": "没找到表头（需要含「订单ID / Order ID」列）", "sampleFirstRows": rows[:3]}))
        return 1

    header = rows[header_index]
    order_col = -1
    affiliate_cols = []
    ad_cols = []
    affiliate_text_cols = []
    for index, cell in enumerate(header):
        if order_col < 0 and match_any(cell, ORDER_ID_PATTERNS):
            order_col = index
            continue
        if match_any(cell, AFFILIATE_PATTERNS):
            affiliate_cols.append(index)
        if match_any(cell, AD_PATTERNS):
            ad_cols.append(index)
        if match_any(cell, AFFILIATE_TEXT_PATTERNS):
            affiliate_text_cols.append(index)

    if order_col < 0:
        print(json.dumps({"ok": False, "error": "没找到订单ID列", "header": header}))
        return 1

    parsed = []
    for row in rows[header_index + 1:]:
        if order_col >= len(row):
            continue
        order_id = str(row[order_col] or "").strip().replace("'", "")
        # 订单号一般是 18-19 位数字（也允许带引号/前缀）
        digits = re.sub(r"\D", "", order_id)
        if len(digits) < 15:
            continue
        affiliate_commission = 0.0
        for index in affiliate_cols:
            if index < len(row):
                affiliate_commission += to_number(row[index])
        ad_fee = 0.0
        for index in ad_cols:
            if index < len(row):
                ad_fee += to_number(row[index])
        affiliate_text = ""
        for index in affiliate_text_cols:
            if index < len(row) and str(row[index]).strip():
                affiliate_text = str(row[index]).strip()
                break
        parsed.append({
            "orderId": digits,
            "affiliateCommission": affiliate_commission,
            "adFee": ad_fee,
            "affiliateText": affiliate_text,
        })

    columns = {
        "headerRow": header_index + 1,
        "orderId": header[order_col] if order_col < len(header) else "",
        "affiliate": [header[i] for i in affiliate_cols if i < len(header)],
        "ad": [header[i] for i in ad_cols if i < len(header)],
        "affiliateText": [header[i] for i in affiliate_text_cols if i < len(header)],
    }
    print(json.dumps({
        "ok": True,
        "total": len(parsed),
        "columns": columns,
        "rows": parsed,
    }, ensure_ascii=False))
    return 0

if __name__ == "__main__":
    sys.exit(main())
