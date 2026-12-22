from backend.pocketpro_standard import architecture, clones, infer
from backend.chat import answer
def test_brain_clones_inference():
 assert architecture()["roles"]["concierge"].startswith("brain")
 c=clones(); assert c["clones"][0]["id"]=="WS-01" and c["timeline"][0]["node"]=="ROOT"
 assert infer("hi","hello")["always_infers"] is True
 r=answer("help"); assert r["always_infers"] and r["inference"] and r["timeline"][-1]["node"]=="next"
def test_start_network_standard():
 s=open("start.sh").read(); assert "Network:" in s and "127.0.0.1" in s and "localhost:" not in s
 assert "0.0.0.0" in open("scripts/resolve_host_ports.sh").read()
