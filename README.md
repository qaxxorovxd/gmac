# GMac

macOS'ning qulay funksiyalari GNOME'da. Tizim ko'rinishi o'zgarmaydi: hamma narsa o'zingizning mavzuingiz (Yaru, Adwaita va boshqalar) ranglari va uslubida chiqadi.

**Talab:** GNOME 42 (Ubuntu 22.04). Barmoq gesture'lari uchun Wayland sessiyasi kerak.

## O'rnatish va yangilash

Ikkalasi uchun ham bitta buyruq:

```bash
curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash
```

GMac yo'q bo'lsa o'rnatadi, bor bo'lsa oxirgi versiyaga yangilaydi. Sozlamalaringiz saqlanib qoladi.

Keyin **tizimdan chiqib (Log Out), qayta kiring**. Yangi kod shundan keyin ishga tushadi.

## Funksiyalar

| Funksiya | Qanday ishlatiladi |
| --- | --- |
| **Fullscreen Spaces** | Ilovani fullscreen qiling (odatda `F11`): u alohida desktopga o'tadi. Fullscreen'dan chiqsangiz, joyiga qaytadi. |
| **Mission Control** | 3 yoki 4 barmoq bilan tepaga suring. |
| **App Exposé** | 3 yoki 4 barmoq bilan pastga suring yoki `Ctrl+Super+↓`. |
| **Desktoplar orasida o'tish** | 3 yoki 4 barmoq bilan chapga yoki o'ngga suring. |
| **Quick Look** | Files'da faylni belgilab, `Space` bosing. |
| **Spotlight** | `Ctrl+Space` |
| **Stage Manager** | O'ng yuqoridagi tizim menyusidan yoqing yoki `Ctrl+Super+S`. Boshida o'chiq turadi. |

### Spotlight

Ilova, fayl nomi yoki misol yozing (`12*(3+4)`, `sqrt(2)`, `200*15%`).

- `↑` `↓`: tanlash, `Enter`: ochish. Hisob natijasida `Enter` uni nusxalaydi.
- `Ctrl+Enter`: ilovani yangi oynada yoki fayl turgan papkani ochish
- `Ctrl+Y`: faylni Quick Look'da ko'rish

Fayllar uy papkangizdan nomi bo'yicha qidiriladi. Yashirin papkalar qaralmaydi.

### Stage Manager

- Chapdagi guruhni bosing: u sahnaga chiqadi, hozirgisi chapga o'tadi.
- `Shift` bilan bosing yoki guruhni o'rtaga sudrang: hozirgi guruhga qo'shiladi.
- Oynani chapdagi qatorga sudrang: sahnadan olinadi.
- O'ng tugma: guruhni ajratish yoki yopish.

## Sozlamalar

Har bir funksiyani alohida o'chirish va tugmalarni almashtirish mumkin:

```bash
gnome-extensions prefs gmac@qaxxorovxd.github.io
```

`Ctrl+Space` kod muharriringizdagi avto-to'ldirish bilan to'qnashsa, shu yerdan almashtiring.

## Muammo bo'lsa

Sessiya turini tekshirish (gesture'lar uchun `wayland` chiqishi kerak):

```bash
echo $XDG_SESSION_TYPE
```

Holat va xatolar:

```bash
gnome-extensions info gmac@qaxxorovxd.github.io
journalctl --user -b -o cat | grep -i gmac
```

## O'chirish

```bash
curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash -s -- --uninstall
```
