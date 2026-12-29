# Fonts of the PDF reports

Embedded into the assembly (`TimeTracking.Api.csproj`) and registered by `ReportStyle`, because the server image has no fonts.

| File | Made from |
|---|---|
| `Inter-Regular.ttf`, `Inter-SemiBold.ttf` | [Inter](https://github.com/rsms/inter), weights 400 and 600 at optical size 14 |
| `SpaceGrotesk-Medium.ttf` | [Space Grotesk](https://github.com/floriankarsten/space-grotesk), weight 500 |

They are fixed weights of the variable fonts in [google/fonts](https://github.com/google/fonts/tree/main/ofl), made with
fontTools (`varLib.instancer`), with every character but only the needed OpenType features (`kern`, `mark`, `mkmk`, `ccmp`,
`locl`, `calt`, `liga`, `tnum`) and without hinting. In Inter `tnum` is limited to digits and
`. , : + −`: its wide hyphen, space and brackets tear text like `08:00-16:30` or `P-001` apart.

Both are under the SIL Open Font License 1.1: `Inter-OFL.txt`, `SpaceGrotesk-OFL.txt`.
