# Printer setup

Receipts are sent as raw bytes straight to the printer rather than through a print dialog. That is what makes a sale complete in seconds instead of waiting on Windows.

## Requirements

- An 80mm thermal printer, ESC/POS compatible (almost all are)
- Installed in Windows with its own driver
- **Shared**, so it has a name the app can address

## Sharing it

Printers and scanners → the printer → Printer properties → **Sharing** → Share this printer. Give it a short name with no spaces, such as `POS80`.

Put that name in `ZZ_PRINTER_NAME`, or in Settings.

## Testing

Complete a test sale. If nothing prints, check in this order:

1. Is the printer on, with paper, and not showing an error light?
2. Does the **share name** exactly match the setting? It is case-sensitive.
3. Can you print a Windows test page? If not, the problem is the driver, not the app.

## Changing what the receipt says

Receipt templates are plain text files in `%APPDATA%\ZZMartsPOS\templates\`. Open `Sale.txt` in Notepad.

- A line starting with `>` is **switched off**. Delete the `>` to switch it on — that is how you add the customer name line.
- `<TOKEN>` is replaced with a value.
- Everything else prints exactly as written, spacing included.

Save the file. The next receipt uses it. No rebuild, no reinstall.

Keep lines within **48 characters** — that is the printable width. Anything longer wraps.

If a template is ever unreadable, a plain built-in receipt is used instead so a sale can always complete.

Related: [[Receipt Template Format]], [[Installing on a new laptop]]
