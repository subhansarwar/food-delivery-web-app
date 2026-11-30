# Generates thin App Router page files that render feature components.
import os, sys
ROUTES = [l.split("|") for l in sys.argv[1:]]
for route, module, comp, title in ROUTES:
    d = os.path.join("src/app/(app)", route)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "page.tsx"), "w", encoding="utf-8") as f:
        f.write(f'import {{ {comp} }} from "@/features/{module}";\n\nexport const metadata = {{ title: "{title}" }};\n\nexport default function Page() {{\n  return <{comp} />;\n}}\n')
    print("wrote", route)
