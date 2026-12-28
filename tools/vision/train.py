"""Trains the digit classifier and writes www/js/digits.js.

Usage: python3 train.py SYNTHETIC_DIR REAL_DIR OUTPUT.js [EPOCHS]
SYNTHETIC_DIR: files from synth.py then extract.js. REAL_DIR: train*.{patch,aux,y} and test*.{patch,aux,y} from real.js.
The network has two answers: the digit (0 = not a digit), and whether it is handwritten.
"""
import base64, glob, json, sys, time
import numpy as np
import torch
from torch import nn
import torch.nn.functional as F

torch.manual_seed(1)
torch.set_num_threads(16)

def load(pattern):
    xs, us, ys = [], [], []
    for f in sorted(glob.glob(pattern + '.y')):
        b = f[:-2]
        y = np.fromfile(f, np.uint8)
        ys.append(y)
        xs.append(np.fromfile(b + '.patch', np.uint8).reshape(-1, 28, 28))
        us.append(np.fromfile(b + '.aux', np.float32).reshape(-1, 6))
    return torch.tensor(np.concatenate(xs)), torch.tensor(np.concatenate(us)), torch.tensor(np.concatenate(ys)).long()

class Net(nn.Module):
    SHAPE = [(1, 12, 1), (12, 24, 2), (24, 24, 1), (24, 48, 2), (48, 32, 1)]

    def __init__(self):
        super().__init__()
        self.conv = nn.ModuleList(nn.Conv2d(a, b, 3, s, 1) for a, b, s in self.SHAPE)
        self.norm = nn.ModuleList(nn.BatchNorm2d(b) for _, b, _ in self.SHAPE)
        self.hidden = nn.Linear(32 * 49 + 6, 64)
        self.out = nn.Linear(64, 11)

    def forward(self, x, u):
        for c, n in zip(self.conv, self.norm):
            x = F.relu(n(c(x)))
        x = F.dropout(torch.cat([x.flatten(1), u], 1), .25, self.training)
        return self.out(F.relu(self.hidden(x)))

    def layers(self):
        """Weights with the normalisation folded in, in the order js/vision.js reads them."""
        for c, n in zip(self.conv, self.norm):
            k = n.weight / torch.sqrt(n.running_var + n.eps)
            yield c.weight * k[:, None, None, None], (c.bias - n.running_mean) * k + n.bias
        yield self.hidden.weight, self.hidden.bias
        yield self.out.weight, self.out.bias

def split(y):
    return torch.where(y > 10, y - 10, y), (y > 10).float()

def loss_of(z, y):
    d, hand = split(y)
    seen = (d > 0).float()
    by_hand = F.binary_cross_entropy_with_logits(z[:, 10], hand, reduction='none')
    return F.cross_entropy(z[:, :10], d, label_smoothing=.02) + .5 * (by_hand * seen).sum() / seen.sum().clamp(min=1)

def report(net, name, data):
    net.eval()
    x, u, y = data
    with torch.no_grad():
        z = torch.cat([net(x[k:k + 4096, None].float() / 255, u[k:k + 4096]) for k in range(0, len(y), 4096)])
    d, hand = split(y)
    ok, real = z[:, :10].argmax(1) == d, d > 0
    kind = (z[:, 10] > 0) == (hand > 0)
    part = lambda m: f'{100 * ok[m].float().mean():.2f}' if m.any() else '-'
    print(f'  {name}: printed {part(real & (hand == 0))} %, handwritten {part(hand > 0)} %, not a digit {part(~real)} %, '
          f'printed or handwritten {100 * kind[real].float().mean():.2f} %', flush=True)

def export(net, path):
    parts, meta = [], []
    for w, b in net.layers():
        w, b = w.detach().numpy(), b.detach().numpy()
        scale = float(np.abs(w).max() / 127)
        parts.append(np.round(w / scale).astype(np.int8).tobytes())
        parts.append(b.astype('<f4').tobytes())
        meta.append({'shape': list(w.shape), 'scale': scale})
    text = json.dumps({'strides': [s for *_, s in Net.SHAPE], 'layers': meta, 'data': base64.b64encode(b''.join(parts)).decode()})
    with open(path, 'w') as f:
        f.write('// Weights of the digit classifier, written by tools/vision/train.py. Do not edit.\n')
        f.write(f"(typeof self !== 'undefined' ? self : globalThis).SUDOKU_DIGITS = {text};\n")

if __name__ == '__main__':
    synthetic, real, output = sys.argv[1:4]
    epochs = int(sys.argv[4]) if len(sys.argv) > 4 else 8
    x, u, y = load(synthetic + '/*')
    rx, ru, ry = load(real + '/train*')
    # The last synthetic grids are kept for checking; real cells are few, so they are repeated.
    hold = len(y) // 40
    held = x[-hold:], u[-hold:], y[-hold:]
    times = max(1, round(.25 * len(y) / len(ry)))
    x, u, y = torch.cat([x[:-hold]] + [rx] * times), torch.cat([u[:-hold]] + [ru] * times), torch.cat([y[:-hold]] + [ry] * times)
    tests = {f.split('/')[-1][:-2]: load(f[:-2]) for f in sorted(glob.glob(real + '/test*.y'))}
    print(len(y), 'pictures,', len(ry), 'real, repeated', times, 'times', flush=True)
    net = Net()
    opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=2e-3)
    size, steps = 512, len(y) // 512 * epochs
    plan = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, steps, pct_start=.2)
    for epoch in range(epochs):
        net.train()
        start, total = time.time(), 0.
        order = torch.randperm(len(y))
        for k in range(len(y) // size):
            i = order[k * size:(k + 1) * size]
            a = x[i, None].float() / 255
            # Small moves and changes of contrast.
            dx, dy = torch.randint(-1, 2, (2,)).tolist()
            a = torch.roll(a, (dy, dx), (2, 3)) ** (0.7 + 0.7 * torch.rand(len(i), 1, 1, 1))
            loss = loss_of(net(a, u[i] + torch.randn(len(i), 6) * .015), y[i])
            opt.zero_grad(); loss.backward(); opt.step(); plan.step()
            total += loss.item()
        print(f'epoch {epoch + 1}: loss {total / (len(y) // size):.4f}, {time.time() - start:.0f} s', flush=True)
        if epoch % 2 or epoch == epochs - 1:
            report(net, 'synthetic', held)
            for name, data in tests.items():
                report(net, name, data)
            net.eval()
            export(net, output)
