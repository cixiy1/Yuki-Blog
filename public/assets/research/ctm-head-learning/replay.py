"""在项目根目录运行 .venv/bin/python -B papers/ctm-head-learning/replay.py
需要本地 M0 源码、词表和保存点。仅在内存中修改模型，不写回。
"""

import contextlib
import hashlib
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import m0
import m0_equilibrium as e
import m0_identity as identity
import m0_join as j
import numpy as np
import torch
from m0_diagnostic import load
from m0_pilot import ROOT

torch.set_num_threads(1)


def model(p):
    with contextlib.redirect_stdout(io.StringIO()):
        return load(p)[0] if p else identity.build(2)


p = e.initial(2)
m = model(p)
m.train()
opt = torch.optim.AdamW(m.parameters(), lr=0.0003)
x, y = j.dataset("train", 556200500, 8)
assert (
    hashlib.sha256(x.numpy().tobytes() + y.numpy().tobytes()).hexdigest()
    == json.loads((ROOT / "order-stats.json").read_text())["streams"]["2"][
        "batches_sha256"
    ][0]
)
print(
    "first queries",
    [
        "".join(
            m0.letters[m0.answers.index(t)] if t in m0.answers else "?" for t in row
        )
        for row in x[:4]
    ],
    "labels",
    y[:4].tolist(),
)
print(
    "optimizer",
    {name: opt.defaults[name] for name in ("lr", "weight_decay", "betas", "eps")},
)
opt.zero_grad(set_to_none=True)
seen = []


def hook(mod, args, out):
    if args[1].size(1) == 5:
        seen.append((args, out[0]))
        out[0].retain_grad()


a = m.core.attention
h = a.register_forward_hook(hook)
loss = e.objective(m, x, y, 2, 0, False)
loss.backward()
h.remove()
with torch.no_grad():
    assert len(seen) == 4
    (q, k, v), out = seen[-1]
    F = torch.nn.functional
    q, k, v = [
        F.linear(t, w, b).reshape(32, -1, 4, 16).transpose(1, 2)
        for t, w, b in zip(
            [q, k, v], a.in_proj_weight.chunk(3), a.in_proj_bias.chunk(3)
        )
    ]
    alpha = ((q @ k.transpose(-1, -2)) / 4).softmax(-1)
    z = alpha @ v
    reconstructed = F.linear(
        z.transpose(1, 2).reshape(32, 1, 64), a.out_proj.weight, a.out_proj.bias
    )
    print("max reconstruction error", (reconstructed - out).abs().max().item())
    assert torch.allclose(reconstructed, out, atol=3e-6)
    g = (out.grad @ a.out_proj.weight).view(32, 4, 1, 16)
    ds = alpha * ((v - z) * g).sum(-1).unsqueeze(2)
    # 用 PyTorch 自动求导独立检查手算的分数梯度。
    with torch.enable_grad():
        scores = ((q @ k.transpose(-1, -2)) / 4).detach().requires_grad_()
        fused = (scores.softmax(-1) @ v).transpose(1, 2).reshape(32, 1, 64)
        predicted = F.linear(fused, a.out_proj.weight, a.out_proj.bias)
        (automatic,) = torch.autograd.grad(predicted, scores, out.grad)
        print("score gradient max error", (automatic - ds).abs().max().item())
        torch.testing.assert_close(automatic, ds, atol=1e-9, rtol=1e-4)
    print("alpha, dL/dscore", alpha[:2, :, 0], ds[:2, :, 0])
    seen.clear()
W = m.core.attention.in_proj_weight
old = W.detach().clone()
grad = W.grad.clone()
norm = torch.nn.utils.clip_grad_norm_(m.parameters(), 1, error_if_nonfinite=True)
clip = W.grad.clone()
opt.step()
with torch.no_grad():
    m.core.decay_params_out.clamp_(1 / 16, 15)
    new = e.objective(m, x, y, 2, 0, False)
print("CE", loss.item(), new.item(), "total norm", float(norm))
print("Grad QKV norm by head", grad.reshape(3, 4, -1).norm(dim=-1))
for h in range(4):
    idx = h * 16
    print(
        f"first q [{idx},0]",
        *(f"{a[idx, 0].item():+.10f}" for a in (old, grad, clip, W, W - old)),
    )
b = np.load(ROOT / "order/scores-2-native.npz")
x = torch.tensor(b["x"])
y = torch.tensor(b["target"])
true = (x[:, None, -1] == x[:, [0, 2]]).int().argmax(-1) * 2


@torch.no_grad()
def inspect(p, ablate=False):
    m = model(p)
    m.eval()
    att = m.core.attention

    # Compute per-head weights just for the last symbol, without modifying forward pass
    def rec(mod, args, output):
        if args[1].size(1) == 5:
            q, k, v = args
            _, mat = mod.forward(q, k, v, need_weights=True, average_attn_weights=False)
            retrieved.append(
                mat[:, :, 0].gather(2, true[:, None, None].expand(-1, 4, 1)).squeeze(-1)
            )

    retrieved = []
    hk = att.register_forward_hook(rec)
    z = j.forward(m, x)
    hk.remove()
    assert len(retrieved) == 4
    print(
        str(p).replace(str(ROOT), ""),
        torch.stack(retrieved).mean((0, 1)).tolist(),
        "acc",
        float((z[-1].argmax(-1) == y).float().mean()),
    )
    if ablate:
        assert np.array_equal(z[-1].argmax(-1).numpy(), b["pred"][128])
        out = att.out_proj.weight
        base = out.clone()
        normal = z[-1].argmax(-1) == y
        print("baseline", normal.sum().item(), normal.view(64, 4).all(1).sum().item())
        for mask in range(1, 16):
            out.copy_(base)
            indices = [i for i in range(4) if mask & (1 << i)]
            for i in indices:
                out[:, 16 * i : 16 * i + 16] = 0
            alt = j.forward(m, x)[-1].argmax(-1)
            ok = alt == y
            print(
                "masked",
                [i + 1 for i in indices],
                ok.sum().item(),
                ok.view(64, 4).all(1).sum().item(),
            )
            print(
                "right-to-wrong / wrong-to-right",
                int((normal & ~ok).sum()),
                int((~normal & ok).sum()),
            )
        out.copy_(base)


for k in [
    None,
    *(ROOT / "sustain-16/2" / f"step{i}.pt" for i in [100, 200, 300, 500]),
    e.initial(2),
    e.folder(2, "ordinary") / "step300.pt",
]:
    inspect(k, bool(k and "ordinary" in str(k)))
