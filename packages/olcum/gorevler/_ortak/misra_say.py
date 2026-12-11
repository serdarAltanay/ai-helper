"""MISRA C:2012 ihlal sayacı (cppcheck misra eklentisi).

Kullanım:
  python misra_say.py <cppcheck> --kurallar 7.1,15.6,... [--haric 8.7] [-Iinclude ...] kaynak.c ...

Her kural için bir test yazar: kaynaklarda (src/ altındaki dosyalarda) o kurala ait ihlal yoksa GECTI.
Ayrıca "misra_diger" testi: listede olmayan (ve hariç tutulmayan) herhangi bir MISRA ihlali varsa KALDI.
Satır içi bastırmalar (--inline-suppr) kullanılmaz. Çıktı: TEST <ad> GECTI|KALDI ... SONUC g/t.
"""
import os
import re
import subprocess
import sys
import tempfile

KOTU_IDLER = {"syntaxError", "internalError", "preprocessorErrorDirective", "unknownMacro", "internalAstError", "cppcheckError", "misra-config"}


def cppcheck_calistir(cppcheck, argumanlar):
    komut = [cppcheck, "--addon=misra", "--addon-python=" + sys.executable, "--enable=style", "--std=c11", "-q",
             "--template={file}:{line}:{id}", "--error-exitcode=0"] + argumanlar
    r = subprocess.run(komut, capture_output=True, text=True, timeout=600)
    bulgular = []
    for satir in (r.stdout + "\n" + r.stderr).splitlines():
        m = re.match(r"^(.*):(\d+):([A-Za-z0-9_.\-]+)\s*$", satir.strip())
        if m:
            bulgular.append((m.group(1).replace("\\", "/"), int(m.group(2)), m.group(3)))
    return bulgular, r


def main():
    a = sys.argv[1:]
    if not a:
        print("kullanim: misra_say.py <cppcheck> --kurallar ... kaynaklar")
        return 2
    cppcheck = a.pop(0)
    kurallar, haric, digerleri = [], [], []
    while a:
        x = a.pop(0)
        if x == "--kurallar":
            kurallar = [k for k in a.pop(0).split(",") if k]
        elif x == "--haric":
            haric = [k for k in a.pop(0).split(",") if k]
        else:
            digerleri.append(x)
    toplam = len(kurallar) + 1

    # Eklenti gerçekten çalışıyor mu? (çalışmazsa temiz kod sanılmasın)
    with tempfile.TemporaryDirectory() as d:
        deneme = os.path.join(d, "deneme.c")
        with open(deneme, "w") as f:
            f.write("void f(int a);\nvoid f(int a)\n{\n    if (a > 0) {\n        goto son;\n    }\nson:\n    return;\n}\n")
        b, r = cppcheck_calistir(cppcheck, [deneme])
        if not any(i == "misra-c2012-15.1" for _, _, i in b):
            print("hata: cppcheck MISRA eklentisi calismiyor:\n" + r.stdout[-2000:] + r.stderr[-2000:])
            print("SONUC 0/%d" % toplam)
            return 2

    bulgular, r = cppcheck_calistir(cppcheck, digerleri)
    kotu = [b for b in bulgular if b[2] in KOTU_IDLER]
    if kotu:
        for f, s, i in kotu:
            print("hata: %s:%d: %s (analiz tamamlanamadi)" % (f, s, i))
        print("SONUC 0/%d" % toplam)
        return 1

    def kaynakta(f):
        f = f.lstrip("./")
        return f.startswith("src/") or "/src/" in f

    misra = [(f, s, i[len("misra-c2012-"):]) for f, s, i in bulgular if i.startswith("misra-c2012-") and kaynakta(f)]
    gecen = 0
    for k in kurallar:
        ihlal = [(f, s) for f, s, kural in misra if kural == k]
        ad = "misra_" + k.replace(".", "_")
        if ihlal:
            print("  hata: kural %s: %d ihlal (%s)" % (k, len(ihlal), ", ".join("%s:%d" % x for x in ihlal[:8])))
            print("TEST %s KALDI" % ad)
        else:
            print("TEST %s GECTI" % ad)
            gecen += 1
    diger = [(f, s, k) for f, s, k in misra if k not in kurallar and k not in haric]
    if diger:
        print("  hata: listede olmayan ihlaller: " + ", ".join("%s:%d:%s" % x for x in diger[:12]))
        print("TEST misra_diger KALDI")
    else:
        print("TEST misra_diger GECTI")
        gecen += 1
    print("SONUC %d/%d" % (gecen, toplam))
    return 0 if gecen == toplam else 1


if __name__ == "__main__":
    sys.exit(main())
