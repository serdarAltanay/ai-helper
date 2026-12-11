#include <stdio.h>
#include "topla.h"
static int gecen, toplam;
static void dene(const char *ad, int ok) {
  toplam++;
  if (ok) gecen++;
  printf("TEST %s %s\n", ad, ok ? "GECTI" : "KALDI");
}
int main(void) {
  dene("pozitif", topla(2, 3) == 5);
  dene("sifir", topla(0, 0) == 0);
  dene("negatif", topla(-4, 1) == -3);
  printf("SONUC %d/%d\n", gecen, toplam);
  return gecen == toplam ? 0 : 1;
}
