"""Normalisation d'une ligne d'ingrédient pour mémoriser son magasin.

« 200 g de lardons fumés » -> « lardons fumes »
« 2 cuillères à soupe d'huile d'olive » -> « huile d'olive »
"""
import re
import unicodedata

UNITS = (
    r"kg|g|gr|grammes?|mg|l|litres?|cl|ml|dl|"
    r"c\.?\s?a\.?\s?s\.?|c\.?\s?a\.?\s?c\.?|cs|cc|cuill[eè]res?(?:\s+a\s+(?:soupe|cafe|the))?|"
    r"pincees?|sachets?|boites?|tranches?|gousses?|brins?|bottes?|feuilles?|"
    r"verres?|tasses?|pots?|paquets?|briques?|morceaux?|filets?|noix|noisettes?|"
    r"poignees?|branches?|zestes?|cubes?|doses?|barquettes?|bouquets?|tiges?|"
    r"tbsp|tsp|cups?|oz|lbs?"
)
QTY = r"(?:\d+(?:[.,/]\d+)?|[½¼¾⅓⅔]|\b(?:une|un|deux|trois|quatre|cinq|six|quelques)\b)"
LEAD = re.compile(
    rf"^\s*(?:{QTY}\s*(?:a|-|à)?\s*)*(?:\b(?:{UNITS})\b\.?\s*)?(?:de\s+la\s+|de\s+l'|de\s+|d'|du\s+|des\s+)?",
    re.IGNORECASE,
)


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def ingredient_key(text: str) -> str:
    s = strip_accents(text.lower().replace("œ", "oe").replace("æ", "ae"))
    s = re.sub(r"\(.*?\)", " ", s)  # parenthèses
    s = re.split(r",(?!\d)", s)[0]  # « tomates, coupées en dés » (mais pas « 1,5 kg »)
    s = s.replace("’", "'")
    for _ in range(2):  # « 2 x 200 g de … »
        s = LEAD.sub("", s, count=1)
        s = re.sub(r"^\s*x\s*", "", s)
    s = re.sub(r"[^a-z' ]+", " ", s)
    # singulier approximatif : « oignons » et « oignon » donnent la même clé
    words = [w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in s.split()]
    return " ".join(words)[:200]


# --- Quantités : regrouper les mêmes ingrédients dans la liste de courses -------------

WORD_NUMBERS = {"un": 1, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5, "six": 6, "sept": 7,
                "huit": 8, "neuf": 9, "dix": 10, "douze": 12}
FRACTIONS = {"½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3}
# unité canonique, coefficient vers la base de sa famille, famille
UNIT_TABLE: list[tuple[str, str, float, str]] = [
    (r"kg|kilos?|kilogrammes?", "g", 1000, "g"),
    (r"mg|milligrammes?", "g", 0.001, "g"),
    (r"g|gr|grs|grammes?", "g", 1, "g"),
    (r"l|litres?", "ml", 1000, "ml"),
    (r"dl|decilitres?", "ml", 100, "ml"),
    (r"cl|centilitres?", "ml", 10, "ml"),
    (r"ml|millilitres?", "ml", 1, "ml"),
    (r"(?:c|cuil|cuill[eè]res?)\.?\s*a\s+soupe|c\.?\s?a\.?\s?s\.?|cs|cas|tbsp", "c. à soupe", 1, "cas"),
    (r"(?:c|cuil|cuill[eè]res?)\.?\s*a\s+(?:cafe|the)|c\.?\s?a\.?\s?c\.?|cc|cac|tsp", "c. à café", 1, "cac"),
]
COUNT_UNITS = (r"pincees?|sachets?|boites?|tranches?|gousses?|brins?|bottes?|feuilles?|verres?|tasses?|pots?|"
               r"paquets?|briques?|morceaux?|filets?|poignees?|branches?|cubes?|doses?|barquettes?|bouquets?|"
               r"tiges?|bocaux|bocal|boules?|rouleaux?|pavés?|paves?|plaques?|blocs?|bouteilles?|canettes?|"
               r"barres?|carres?|carrés?|coupelles?|portions?|tablettes?|cuill[eè]res?")
NUM = r"(?:\d+(?:[.,]\d+)?(?:\s*/\s*\d+)?|[½¼¾⅓⅔]|(?:une|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze)\b)"
QTY_RE = re.compile(
    rf"^\s*(?P<a>{NUM})(?:\s*(?:a|à|-|ou)\s*(?P<b>{NUM}))?(?:\s*x\s*(?P<m>{NUM}))?\s*", re.IGNORECASE)
DE_RE = re.compile(r"^(?:de\s+la\s+|de\s+l'|de\s+|d'|du\s+|des\s+)", re.IGNORECASE)


def _num(s: str) -> float:
    s = s.strip().lower()
    if s in FRACTIONS:
        return FRACTIONS[s]
    if s in WORD_NUMBERS:
        return WORD_NUMBERS[s]
    if "/" in s:
        a, b = s.split("/")
        return float(a.replace(",", ".")) / float(b) if float(b) else 0
    return float(s.replace(",", "."))


def _fold(text: str) -> str:
    """Même longueur que le texte, sans accents ni majuscules (pour repérer quantité et unité)."""
    return "".join((strip_accents(c) or c)[0] for c in text).lower()


def parse_quantity(text: str) -> tuple[float | None, str | None, str]:
    """« 2 x 200 g de lardons fumés » -> (400.0, "g", "lardons fumés").

    Unité : "g", "ml", "c. à soupe", "c. à café", une unité de comptage au singulier (« pot »…)
    ou None (pièces : « 3 oignons »). Quantité None si la ligne n'en indique pas (« sel »).
    """
    t = unicodedata.normalize("NFC", text.strip()).replace("’", "'")
    f = _fold(t)
    m = QTY_RE.match(f)
    amount = None
    pos = 0
    if m:
        amount = max(_num(m["a"]), _num(m["b"])) if m["b"] else _num(m["a"])  # « 2 à 3 » : de quoi faire
        pos = m.end()
        # « 2 x 200 g » (multiplicateur avant) ou « 200 g x 2 »
        lead = re.match(rf"x\s*({NUM})\s*", f[pos:])
        if lead:
            amount *= _num(lead[1])
            pos += lead.end()
        elif m["m"]:
            amount *= _num(m["m"])
    if m is None and re.match(r"quelques?\s", f):  # « quelques feuilles de basilic »
        pos = re.match(r"quelques?\s+", f).end()
        cu = re.match(rf"({COUNT_UNITS})\b\s*", f[pos:])
        if cu:
            pos += cu.end()
    unit = None
    rest = f[pos:]
    for pattern, canon, factor, _family in UNIT_TABLE:
        um = re.match(rf"(?:{pattern})\b\.?\s*", rest)
        if um and amount is not None:
            unit, amount, pos = canon, amount * factor, pos + um.end()
            break
    else:
        um = re.match(rf"({COUNT_UNITS})\b\s*", rest) if amount is not None else None
        if um:
            word = t[pos:pos + len(um[1])].lower()  # avec ses accents : « boîte »
            unit = word[:-1] if word.endswith(("s", "x")) and len(word) > 3 else word
            unit = {"bocau": "bocal", "morceau": "morceau"}.get(unit, unit)
            pos += um.end()
    name = DE_RE.sub("", t[pos:].strip())
    name = re.sub(r"\s*\(.*?\)\s*", " ", name).split(",")[0].strip()
    return amount, unit, name or t


SIZE_WORDS = {"gros", "grosse", "grosses", "petit", "petite", "petits", "petites", "moyen", "moyenne", "moyens",
              "moyennes", "entier", "entiere", "entiers", "entieres", "beau", "belle", "beaux", "belles", "bel"}


def group_key(text: str) -> str:
    """Clé de regroupement : le nom de l'ingrédient sans quantité, accents ni pluriel, et sans
    adjectif de taille (« 2 gros oignons » et « 1 oignon » -> « oignon »)."""
    name = parse_quantity(text)[2]
    s = strip_accents(name.lower().replace("œ", "oe").replace("æ", "ae")).replace("’", "'")
    s = re.sub(r"[^a-z' ]+", " ", s)
    words = [w for w in s.split() if w not in SIZE_WORDS]
    words = [w[:-1] if len(w) > 3 and w.endswith(("s", "x")) and not w.endswith("ss") else w for w in words]
    return " ".join(words)[:200] or ingredient_key(text)


def _fmt(x: float) -> str:
    x = round(x, 2)
    return (f"{x:.2f}".rstrip("0").rstrip(".") if x != int(x) else str(int(x))).replace(".", ",")


def format_amount(amount: float, unit: str | None) -> str:
    if unit == "g":
        return f"{_fmt(amount / 1000)} kg" if amount >= 1000 else f"{_fmt(amount)} g"
    if unit == "ml":
        if amount >= 1000:
            return f"{_fmt(amount / 1000)} l"
        return f"{_fmt(amount / 10)} cl" if amount >= 10 else f"{_fmt(amount)} ml"
    if unit is None:
        return _fmt(amount)
    plural = amount > 1 and unit not in ("c. à soupe", "c. à café") and not unit.endswith(("s", "x"))
    word = (unit[:-2] + "aux") if plural and unit.endswith("al") else unit + ("s" if plural else "")
    return f"{_fmt(amount)} {word}"


def merged_text(lines: list[str]) -> str:
    """Une ligne pour plusieurs fois le même ingrédient : « Lardons fumés — 350 g + 1 barquette »."""
    if len(lines) == 1:
        return lines[0]
    totals: dict[str | None, float] = {}
    names: list[str] = []
    for line in lines:
        amount, unit, name = parse_quantity(line)
        # sans adjectif de taille : « gros oignons » -> « oignons »
        words = [w for w in name.split() if strip_accents(w.lower()) not in SIZE_WORDS]
        names.append(" ".join(words) or name)
        if amount is not None:
            totals[unit] = totals.get(unit, 0) + amount
    pieces = totals.get(None, 0)
    plural = [n for n in names if n.split()[0].endswith(("s", "x"))]  # « pommes de terre »
    # le nom le plus simple, au pluriel s'il y a plusieurs pièces (« Oignons — 3 »)
    name = min(plural if pieces > 1 and plural else names, key=len)
    if pieces > 1 and " " not in name and not name.endswith(("s", "x", "z")):
        name += "x" if name.endswith(("eau", "eu")) else "s"
    name = name[:1].upper() + name[1:]
    order = sorted(totals, key=lambda u: (0 if u in ("g", "ml") else 1 if u is None else 2, u or ""))
    qty = " + ".join(format_amount(totals[u], u) for u in order)
    return f"{name} — {qty}" if qty else name
