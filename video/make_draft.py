#!/usr/bin/env python3
"""Render Sealed Giving FINAL video: slide cards + Piper TTS + burned captions.

Live proof version (2026-12-18): contract + receipt #1 on BSC testnet,
real tx hashes from DEPLOYMENT.md. No DEMO label, no faked results.
Run from build/video/:  .venv/bin/python make_draft.py
Needs: en_US-lessac-medium.onnx (+json), ffmpeg.
"""
import subprocess, textwrap, os, re

CONTRACT = "0x980371d60bf70df9091d4b9ca60403afa7eeacc3"
APP = "classy-shortbread-04738f.netlify.app"

SECTIONS = [
    ("Sealed Giving",
     "Prove you paid your zakat or tithe —\nwithout revealing your wealth or income.\n\nLive on BNB Smart Chain testnet\nZama FHE · Season 6",
     "Prove you paid your zakat, without showing anyone your wealth. On a normal blockchain, that's impossible: the payment amount gives your wealth away. Two point five percent of what? Anyone can do the maths backwards. Sealed Giving fixes that with Zama F H E on B N B Chain. It works for zakat and for tithe: two traditions, same privacy problem, same sealed receipt. And this is live, right now, on B N B Smart Chain testnet."),
    ("The problem",
     "Pay publicly  ->  wealth leaks\nPay privately  ->  no proof\nShow records  ->  revealed everything\n\nNeed: a receipt that proves fulfilment only.",
     "Zakat is two point five percent of qualifying wealth. Tithe is ten percent of income. Both depend on a number people keep private. Pay publicly and you leak it. Pay privately and there's no proof. Show your records to a verifier and you've revealed everything to prove one thing. We need a receipt that proves fulfilment and nothing else. A mosque, a church, or your own family should be able to check the giving happened, without ever learning what you earn or what you own."),
    ("Live: declare (encrypted)",
     f"App: {APP}\nContract: {CONTRACT[:10]}…{CONTRACT[-6:]}\nReceipt #1: declared base 40,000 (encrypted)\nDeclare tx: 0x407ee73e…16248\nDue computed on ciphertext: 1,000",
     "Here's the live proof. The app is online, and the contract is deployed on B N B testnet; both links are on screen and in the description. For receipt number one, I declared a zakat base of forty thousand, encrypted in the browser before it touched the chain. The contract only ever saw ciphertext. On that encrypted number it computed what's due: two point five percent above the nisab threshold, so one thousand. Only I can decrypt my own amount due. Below the threshold, due is zero and the receipt is fulfilled with no payment at all."),
    ("Live: pay — and try to cheat",
     "Pay 999 of 1,000 due (underpay by 1)\ntx 0x9c437605…bf58\n-> receipt: NOT fulfilled  ✗\nTop up 1  ·  tx 0x50fc2cc5…3d78\n-> receipt: fulfilled  ✓",
     "Then I tried to cheat, for real, on testnet. I paid nine hundred ninety-nine, one unit less than the one thousand due, also encrypted. The contract checked paid against due entirely on ciphertext, and the public receipt stayed not fulfilled. There is no way to flip it without covering the amount. Then I topped up the missing one unit, and the receipt flipped to fulfilled, yes. Both transactions are on the explorer; the hashes are on screen. Top-ups accumulate, so an honest mistake is easy to fix, but a deliberate underpayment can never pass."),
    ("The public receipt",
     "Receipt #1 · Fulfilled: YES ✓\nWealth:  encrypted\nAmount due:  encrypted (owner: 1,000)\nAmount paid:  encrypted (owner: 1,000)\nStranger decrypt attempt: refused (ACL)",
     "This is the public receipt anyone can see: mode, period, and one boolean, fulfilled, yes. Wealth, amount due, amount paid: encrypted, and only the owner can decrypt them. I decrypted mine with a signed permit: due one thousand, paid one thousand. A stranger trying to decrypt my amounts is refused by the access control list. That test is in the repo, along with ten others covering nisab edges, exact payment, and overpayment. All eleven pass."),
    ("Give in private. Prove it in public.",
     f"App: {APP}\nContract: {CONTRACT[:10]}…{CONTRACT[-6:]}\nHonest limits: proves the maths on\nsubmitted numbers; nisab simplified.\nNot a fatwa. Not financial advice.",
     "Honest limits: this proves the maths on the numbers you submit; it cannot prove your declared wealth is complete, and the nisab rules are simplified for the demo. Payment currently records the encrypted amount on-chain; binding it to a confidential token transfer is the next step, and we say so in the app instead of faking it. Sealed Giving: give in private, prove it in public. Built with Zama on B N B Chain testnet. Try the live app, check receipt number one on the explorer, and read the open-source code."),
]

BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
os.makedirs("segments", exist_ok=True)
parts = []
for i, (title, body, narration) in enumerate(SECTIONS):
    wav = f"segments/vo{i}.wav"
    subprocess.run([".venv/bin/piper", "-m", "en_US-lessac-medium.onnx",
                    "--length-scale", "1.08", "-f", wav],
                   input=narration.encode(), check=True)
    dur = float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", wav]))
    open(f"segments/title{i}.txt", "w").write(title)
    open(f"segments/body{i}.txt", "w").write(body)
    # Burned captions: sentence chunks, time-proportional to chunk length.
    clean = narration.replace("F H E", "FHE").replace("B N B", "BNB")
    sentences = re.split(r"(?<=[.!?])\s+", clean)
    chunks, cur = [], ""
    for s in sentences:
        if len(cur) + len(s) > 150 and cur:
            chunks.append(cur); cur = s
        else:
            cur = (cur + " " + s).strip()
    if cur:
        chunks.append(cur)
    total_chars = sum(len(c) for c in chunks) or 1
    filters = [
        f"drawtext=expansion=none:fontfile={BOLD}:textfile=segments/title{i}.txt:fontsize=54:"
        f"fontcolor=0xf0b90b:x=(w-text_w)/2:y=90",
        f"drawtext=expansion=none:fontfile={REG}:textfile=segments/body{i}.txt:fontsize=33:"
        f"fontcolor=white:x=(w-text_w)/2:y=215:line_spacing=14",
    ]
    t = 0.0
    for j, c in enumerate(chunks):
        span = dur * len(c) / total_chars
        cap = "\n".join(textwrap.wrap(c, 74))
        open(f"segments/cap{i}_{j}.txt", "w").write(cap)
        filters.append(
            f"drawtext=expansion=none:fontfile={REG}:textfile=segments/cap{i}_{j}.txt:fontsize=25:"
            f"fontcolor=0xdddddd:x=(w-text_w)/2:y=h-110:line_spacing=8:"
            f"enable='between(t,{t:.2f},{t + span:.2f})'")
        t += span
    seg = f"segments/seg{i}.mp4"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi",
                    "-i", f"color=c=0x0d1117:s=1280x720:r=30:d={dur:.2f}",
                    "-i", wav, "-vf", ",".join(filters), "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", seg], check=True)
    parts.append(seg)
    print(i, title, f"{dur:.1f}s")

open("segments/list.txt", "w").write("".join(f"file '{os.path.basename(p)}'\n" for p in parts))
subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0",
                "-i", "segments/list.txt", "-c", "copy",
                "sealed-giving-final.mp4"], check=True)
print("wrote sealed-giving-final.mp4")
