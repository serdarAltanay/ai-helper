/* C ile derlenen bir kullanıcının gördüğü çerçeve düzeni. */
#include <protokol/cerceve.h>

size_t c_tarafi_cerceve_boyutu(void);
size_t c_tarafi_azami_yuk(void);

size_t c_tarafi_cerceve_boyutu(void)
{
    return sizeof(cerceve_t);
}

size_t c_tarafi_azami_yuk(void)
{
    return PROTOKOL_AZAMI_YUK;
}
