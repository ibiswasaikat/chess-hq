#!/usr/bin/env python3
# The player network (optional; step 8 in README.md). Maia-3 predicts human moves from the position and the player's rating; here
# the rating is replaced by a code, 128 numbers learned for each player from their own games, and the network itself is
# retrained on all the players' games. Each player's moves then start from a network that has seen how they play, and
# the style (fit.py) is learned on top of it. Needs PyTorch (backend/train.py adds it on first use) and an Apple GPU.
#   python net.py codes <key>...   learn these players' codes with the network as it is (a few minutes each)
#   python net.py network [key...] retrain the network and every player's code on all the players' positions (about
#                                  two hours on an Apple GPU), starting again from Maia-3 as published
#   python net.py score <key>...   the network's log probabilities for each of their positions (adds "logpn" to
#                                  <key>.pos.jsonl, which features.mjs uses in place of plain Maia-3's)
#   python net.py export <out>     the network for the app (players.onnx; the codes go into styles.json)
# Positions come from extract.py: <key>.pos.jsonl, and <key>.tok.npz with each one as the network sees it (the last 8
# positions). Held-out positions (every 10th) are never trained on, so the report's numbers stay honest. Positions count
# by the same weights as in fit.py (best years, or recent games for active players).
# Files in <STYLE_DATA>/net: maia3-5m.pt (Maia-3 as published, downloaded once), players.pt (the retrained network) and
# codes.json (each player's code, and when the network was made).
# The network code in maia3/ is from github.com/CSSLab/maia3 (AGPL-3.0).
import json, math, os, sys, time, types, urllib.request
import numpy as np
import torch
import torch.nn.functional as F

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from maia3.models import MAIA3Model  # noqa: E402
import fit  # noqa: E402  (recency weights)

DIR = os.environ.get("STYLE_DATA") or os.path.join(HERE, "data")
NET = os.path.join(DIR, "net")
WEB = os.path.join(HERE, "..", "..", "AI0", "web")
BASE_URL = "https://huggingface.co/UofTCSSLab/Maia3-5M/resolve/main/maia3-5m.pt"
CONFIG = dict(history=8, use_padding=True, include_time_info=False, dim_emb=128, num_blocks=8, mlp_ratio=2.0, dropout=0.0,
              use_gab=True, use_relative_bias=False, use_absolute_pe=False, use_rms_norm=True, omit_qkv_biases=True,
              activation="gelu", dim_vit=256, head_hid_dim=256, num_heads=8, gab_gen_size=64, gab_per_square_dim=0,
              gab_intermediate_dim=64)   # Maia-3 5M, as in maia3/model_registry.py
ELO, NMOVES = 2600, 4352
DEV = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
MOVES = {m: i for i, m in enumerate(json.load(open(os.path.join(WEB, "moves.json"))))}
mirror = lambda u: u[0] + str(9 - int(u[1])) + u[2] + str(9 - int(u[3])) + u[4:]


def log(*a): print(*a, flush=True)


# ---------- the network ----------
def rating(model, elo=ELO):
    """Maia-3's own input for a rating: a blend of its lowest and highest rating inputs."""
    w = min(max(elo, 0), 5000) / 5000
    return w * model.elo_embedding_low.weight[0] + (1 - w) * model.elo_embedding_high.weight[0]


def forward(model, tokens, me, oppo):
    """MAIA3Model.forward with the player's code (B, 128) in place of their rating, and the promotion moves built in one
    step instead of a 256-step loop (each step there makes the GPU stop and wait). Same outputs as the original."""
    tokens = tokens[:, :, :12 * model.cfg.history]
    s, o = me.unsqueeze(1).expand(-1, 64, -1), oppo.unsqueeze(1).expand(-1, 64, -1)
    x = model.transformer(model.token_projection(torch.cat([tokens, s, o], dim=-1)))
    fr, to = model.proj_sq_from(x[:, :64]), model.proj_sq_to(x[:, :64])
    base = torch.einsum("bid,bjd->bij", fr, to) / math.sqrt(model.cfg.head_hid_dim)
    pb = model.promo_bias_proj(to[:, 56:64]) * math.sqrt(model.cfg.head_hid_dim)
    promo = (base[:, 48:56, 56:64].unsqueeze(-1) + pb.unsqueeze(1)).reshape(x.size(0), 256)
    v = model.last_ln(x.mean(dim=1))
    return torch.cat([base.reshape(x.size(0), 4096), promo], dim=1), model.fc_value(F.relu(model.fc_value_hid(v)))


def base_model():
    path = os.path.join(NET, "maia3-5m.pt")
    if not os.path.exists(path):
        os.makedirs(NET, exist_ok=True); log("Downloading Maia-3 (21 MB, once)")
        urllib.request.urlretrieve(BASE_URL, path + ".part"); os.replace(path + ".part", path)
    model = MAIA3Model(types.SimpleNamespace(**CONFIG))
    ck = torch.load(path, map_location="cpu", weights_only=True)
    sd = ck.get("model_state_dict", ck)
    missing, unexpected = model.load_state_dict({k.replace("smolgen", "gab"): v for k, v in sd.items()}, strict=False)
    if missing or unexpected: raise RuntimeError(f"Maia-3 weights don't fit: {missing[:3]} {unexpected[:3]}")
    return model


def load_net():
    """The player network (players.pt) and the players' codes (codes.json), or None before the first `network`."""
    path = os.path.join(NET, "players.pt")
    if not os.path.exists(path): return None, {}
    model = MAIA3Model(types.SimpleNamespace(**CONFIG))
    model.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
    cs = json.load(open(os.path.join(NET, "codes.json")))
    return model.to(DEV).eval(), {k: torch.tensor(v) for k, v in cs.items() if not k.startswith("_")}


def save_codes(codes, trained=None):
    """codes.json: each player's code, and when the network was last made (_trained)."""
    path = os.path.join(NET, "codes.json")
    old = json.load(open(path)) if os.path.exists(path) else {}
    out = {"_trained": trained or old.get("_trained"), **{k: [round(float(x), 6) for x in v.cpu()] for k, v in codes.items()}}
    json.dump(out, open(path + ".part", "w")); os.replace(path + ".part", path)


def save_net(model):
    path = os.path.join(NET, "players.pt"); os.makedirs(NET, exist_ok=True)
    torch.save({k: v.detach().cpu() for k, v in model.state_dict().items()}, path + ".part"); os.replace(path + ".part", path)


# ---------- positions ----------
def positions(key):
    """A player's positions as the network sees them: packed tokens, the legal moves' indices, the move played, weights."""
    toks = np.load(os.path.join(DIR, f"{key}.tok.npz"))["tokens"]
    legal, cnt, target, yr = [], [], [], []
    for line in open(os.path.join(DIR, f"{key}.pos.jsonl")):
        r = json.loads(line); black = r["fen"].split(" ")[1] == "b"
        idx = [MOVES[mirror(u) if black else u] for u in r["legal"]]
        legal.extend(idx); cnt.append(len(idx)); target.append(idx[r["y"]]); yr.append(r.get("yr") or 0)
    if len(cnt) != len(toks): raise RuntimeError(f"{key}: {len(toks)} token rows for {len(cnt)} positions")
    cnt = np.array(cnt, np.int32)
    return {"tokens": toks, "legal": np.array(legal, np.int16), "cnt": cnt, "target": np.array(target, np.int16),
            "off": np.concatenate([[0], np.cumsum(cnt)[:-1]]).astype(np.int64),
            "rw": fit.recency(key, np.array(yr)).astype(np.float32), "held": np.arange(len(cnt)) % 10 == 0}


def batch(d, r):
    toks = torch.from_numpy(np.unpackbits(d["tokens"][r], axis=1).reshape(len(r), 64, 96).astype(np.float32)).to(DEV)
    mask = np.zeros((len(r), NMOVES), bool)
    cols = d["legal"][np.concatenate([np.arange(o, o + c) for o, c in zip(d["off"][r], d["cnt"][r])])]
    mask[np.repeat(np.arange(len(r)), d["cnt"][r]), cols] = True
    return toks, torch.from_numpy(mask).to(DEV), torch.from_numpy(d["target"][r].astype(np.int64)).to(DEV)


def logp_played(logits, mask, target):
    lp = torch.log_softmax(logits.float().masked_fill(~mask, float("-inf")), dim=-1)
    return lp.gather(1, target[:, None]).squeeze(1)


def autocast():
    return torch.autocast(device_type=DEV.type, dtype=torch.bfloat16) if DEV.type == "mps" else torch.autocast("cpu", enabled=False)


# ---------- commands ----------
def codes(keys):
    """Each player's code with the network fixed: from their last code (one pass over their positions), or for a new
    player from the average of the others (three passes)."""
    model, cs = load_net()
    if model is None: raise RuntimeError("No player network yet: run `net.py network` first")
    for p in model.parameters(): p.requires_grad_(False)
    avg = torch.stack(list(cs.values())).mean(0) if cs else rating(model).detach().cpu()
    oppo = rating(model).detach()
    for key in keys:
        t0, d = time.time(), positions(key)
        rows = np.flatnonzero(~d["held"]); rng = np.random.default_rng(0)
        code = torch.nn.Parameter(cs.get(key, avg).clone().to(DEV))
        opt = torch.optim.Adam([code], lr=3e-3)
        for _ in range(1 if key in cs else 3):
            order = rng.permutation(rows)
            for s in range(0, len(order), 512):
                r = np.sort(order[s:s + 512]); toks, mask, t = batch(d, r)
                with autocast(): lm = forward(model, toks, code.expand(len(r), -1), oppo.expand(len(r), -1))[0]
                loss = -(logp_played(lm, mask, t) * torch.from_numpy(d["rw"][r]).to(DEV)).mean()
                opt.zero_grad(); loss.backward(); opt.step()
        cs[key] = code.detach().cpu(); save_codes(cs)
        log(f"{key}: code learned in {time.time() - t0:.0f} s")


def network(keys=None, epochs=1, batch_size=1024, lr_net=3e-5, lr_code=3e-3):
    """Maia-3 retrained on these players' training positions (default: every player with a tok.npz), with a code per
    player, from Maia-3 as published."""
    keys = keys or sorted(f[:-8] for f in os.listdir(DIR) if f.endswith(".tok.npz"))
    parts = [positions(k) for k in keys]
    pid = np.concatenate([np.full(len(p["cnt"]), i, np.int64) for i, p in enumerate(parts)])
    D = {k: np.concatenate([p[k] for p in parts]) for k in ("tokens", "cnt", "legal", "target", "rw", "held")}
    D["off"] = np.concatenate([[0], np.cumsum(D["cnt"])[:-1]]); del parts
    rows = np.flatnonzero(~D["held"])
    log(f"Retraining the network on {len(rows):,} positions of {len(keys)} players")
    model = base_model().to(DEV)
    emb = torch.nn.Embedding(len(keys), 128).to(DEV)
    with torch.no_grad(): emb.weight.copy_(rating(model).expand(len(keys), -1))
    opt = torch.optim.AdamW([{"params": model.parameters(), "lr": lr_net, "weight_decay": 1e-5},
                             {"params": emb.parameters(), "lr": lr_code, "weight_decay": 0.0}])
    rng, t0, steps = np.random.default_rng(0), time.time(), len(rows) // batch_size
    for ep in range(epochs):
        model.train(); order = rng.permutation(rows)
        for i in range(steps):
            r = np.sort(order[i * batch_size:(i + 1) * batch_size]); toks, mask, t = batch(D, r)
            with autocast():
                lm = forward(model, toks, emb(torch.from_numpy(pid[r]).to(DEV)), rating(model).expand(len(r), -1))[0]
            loss = -(logp_played(lm, mask, t) * torch.from_numpy(D["rw"][r]).to(DEV)).mean()
            opt.zero_grad(); loss.backward(); opt.step()
            if (i + 1) % 100 == 0:
                done, el = ep * steps + i + 1, time.time() - t0
                log(f"network {done / (epochs * steps):.0%}: about {el / done * (epochs * steps - done) / 60:.0f} min left")
    model.eval(); save_net(model)
    save_codes({k: emb.weight[i].detach() for i, k in enumerate(keys)}, trained=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
    log(f"Network retrained in {(time.time() - t0) / 60:.0f} min")


@torch.no_grad()
def score(keys):
    """Adds "logpn" (the network's log probability of each legal move, with the player's code) to their positions."""
    model, cs = load_net()
    oppo = rating(model)
    for key in keys:
        if key not in cs: log(f"{key}: no code yet"); continue
        d, path = positions(key), os.path.join(DIR, f"{key}.pos.jsonl")
        out, code = [], cs[key].to(DEV)
        for s in range(0, len(d["cnt"]), 1024):
            r = np.arange(s, min(s + 1024, len(d["cnt"]))); toks, mask, _ = batch(d, r)
            lp = torch.log_softmax(forward(model, toks, code.expand(len(r), -1), oppo.expand(len(r), -1))[0].masked_fill(~mask, float("-inf")), -1).cpu().numpy()
            for j, i in enumerate(r):
                out.append(lp[j, d["legal"][d["off"][i]:d["off"][i] + d["cnt"][i]]])
        with open(path + ".part", "w") as f:
            for line, lp in zip(open(path), out):
                rec = json.loads(line); rec["logpn"] = [round(float(v), 5) for v in lp]; f.write(json.dumps(rec) + "\n")
        os.replace(path + ".part", path)
        log(f"{key}: scored {len(out)} positions")


def export(out_path):
    """players.onnx: inputs tokens (B, 64, 96), self_code (B, 128), self_elo and oppo_elo (B,) int64; outputs logits_move,
    logits_value, as maia3-5m.onnx. self_elo moves the code along Maia-3's rating direction (2600 leaves it as learned).
    Weights are stored in half precision and widened when the app loads them."""
    import onnx
    from onnx import helper, numpy_helper, TensorProto
    model, _ = load_net(); model = model.cpu().eval()

    class RMS(torch.nn.Module):     # nn.RMSNorm written out: ONNX has no RMSNorm before opset 23
        def __init__(self, n):
            super().__init__(); self.weight, self.eps, self.k = n.weight, n.eps, len(n.normalized_shape)
        def forward(self, x):
            eps = self.eps if self.eps is not None else torch.finfo(x.dtype).eps
            return x * torch.rsqrt(x.pow(2).mean(tuple(range(-self.k, 0)), keepdim=True) + eps) * self.weight

    def swap(m):
        for name, ch in m.named_children():
            if isinstance(ch, torch.nn.RMSNorm): setattr(m, name, RMS(ch))
            else: swap(ch)
    swap(model)

    class App(torch.nn.Module):
        def __init__(self, m):
            super().__init__(); self.m = m
        def forward(self, tokens, self_code, self_elo, oppo_elo):
            lo, hi = self.m.elo_embedding_low.weight[0], self.m.elo_embedding_high.weight[0]
            me = self_code + ((self_elo.clamp(0, 5000).float() - ELO) / 5000)[:, None] * (lo - hi)
            op = (oppo_elo.clamp(0, 5000).float() / 5000)[:, None] * lo + (1 - oppo_elo.clamp(0, 5000).float() / 5000)[:, None] * hi
            return forward(self.m, tokens, me, op)

    ex = (torch.zeros(2, 64, 96), torch.zeros(2, 128), torch.full((2,), ELO, dtype=torch.int64), torch.full((2,), ELO, dtype=torch.int64))
    tmp = out_path + ".tmp"
    names = ["tokens", "self_code", "self_elo", "oppo_elo"]
    torch.onnx.export(App(model).eval(), ex, tmp, dynamo=False, opset_version=18, input_names=names,
                      output_names=["logits_move", "logits_value"],
                      dynamic_axes={n: {0: "batch"} for n in names + ["logits_move", "logits_value"]})
    m = onnx.load(tmp); os.remove(tmp)
    g, keep, casts = m.graph, [], []
    for t in list(g.initializer):
        a = numpy_helper.to_array(t)
        if a.dtype == np.float32 and a.size >= 256:
            h = numpy_helper.from_array(a.astype(np.float16), t.name + "_f16")
            keep.append(h); casts.append(helper.make_node("Cast", [h.name], [t.name], to=TensorProto.FLOAT))
        else: keep.append(t)
    del g.initializer[:]; g.initializer.extend(keep)
    nodes = casts + list(g.node); del g.node[:]; g.node.extend(nodes)
    m.ir_version = 10; onnx.checker.check_model(m); onnx.save(m, out_path)
    log(f"Wrote {os.path.basename(out_path)} ({os.path.getsize(out_path) / 1e6:.1f} MB)")


if __name__ == "__main__":
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == "codes": codes(args)
    elif cmd == "network": network(args, epochs=int(os.environ.get("EPOCHS", 1)))
    elif cmd == "score": score(args)
    elif cmd == "export": export(args[0])
    else: sys.exit(__doc__)
