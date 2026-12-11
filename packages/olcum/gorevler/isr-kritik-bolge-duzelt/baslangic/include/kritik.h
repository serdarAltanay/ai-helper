/* kritik.h - iç içe kullanılabilen kritik bölge.
 * kritik_gir() kesmeleri kapatır. En dıştaki kritik_cik(), kesme maskesini en dıştaki kritik_gir()
 * çağrılmadan önceki durumuna geri getirir (önceden kapalıysa kapalı kalır). Hem ana bağlamdan hem
 * kesme servis rutinlerinden çağrılabilir. */
#ifndef KRITIK_H
#define KRITIK_H

void kritik_gir(void);
void kritik_cik(void);

#endif
