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
    s = s.split(",")[0]  # « tomates, coupées en dés »
    s = s.replace("’", "'")
    for _ in range(2):  # « 2 x 200 g de … »
        s = LEAD.sub("", s, count=1)
        s = re.sub(r"^\s*x\s*", "", s)
    s = re.sub(r"[^a-z' ]+", " ", s)
    # singulier approximatif : « oignons » et « oignon » donnent la même clé
    words = [w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in s.split()]
    return " ".join(words)[:200]
