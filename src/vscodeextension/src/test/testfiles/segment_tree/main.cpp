#include <bits/stdc++.h>
using namespace std;

// Miền giá trị: 26 chữ cái [0, 25], cây sâu 6 tầng (ceil(log2 26) + 1 = 6 nút trên một đường).
// Mỗi chữ cái ban đầu tạo 6 nút, mỗi lần split tạo tối đa 6 nút, mỗi truy vấn split 2 lần.
const int SIGMA = 26, DEPTH = 6;
const int MAXN = 100000, MAXQ = 50000;
const int MAXNODES = (MAXN + 2 * MAXQ) * DEPTH + 5;
int lc[MAXNODES], rc[MAXNODES], cnt[MAXNODES];
int nodes = 0;

int build_leaf(int l, int r, int x) {
    int v = ++nodes;
    cnt[v] = 1;
    if (l == r) return v;
    int m = (l + r) / 2;
    if (x <= m) lc[v] = build_leaf(l, m, x);
    else        rc[v] = build_leaf(m + 1, r, x);
    return v;
}

int merge(int a, int b, int l, int r) {
    if (!a || !b) return a ^ b;
    cnt[a] += cnt[b];
    if (l == r) return a;
    int m = (l + r) / 2;
    lc[a] = merge(lc[a], lc[b], l, m);
    rc[a] = merge(rc[a], rc[b], m + 1, r);
    return a;
}

// Tách cây t: t giữ k phần tử nhỏ nhất, hàm trả về cây chứa phần còn lại.
int split(int &t, int k, int l, int r) {
    if (!t || k >= cnt[t]) return 0;          // t giữ hết, phần còn lại rỗng
    if (k == 0) { int u = t; t = 0; return u; }   // chuyển cả cây sang phần còn lại
    int u = ++nodes;
    if (l == r) {                             // lá có cnt[t] > k bản sao: chia số lượng
        cnt[u] = cnt[t] - k;
        cnt[t] = k;
        return u;
    }
    int m = (l + r) / 2, left_size = cnt[lc[t]];
    if (k <= left_size) {
        rc[u] = rc[t]; rc[t] = 0;             // cả nửa phải sang phần còn lại
        lc[u] = split(lc[t], k, l, m);
    } else {
        rc[u] = split(rc[t], k - left_size, m + 1, r);
    }
    cnt[t] = cnt[lc[t]] + cnt[rc[t]];
    cnt[u] = cnt[lc[u]] + cnt[rc[u]];
    return u;
}

struct Block { int root; bool desc; };
map<int, Block> blocks;                       // vị trí bắt đầu -> khối (đoạn đã sắp xếp)

// Bảo đảm có một khối bắt đầu đúng tại vị trí p.
void cut(int p, int n) {
    if (p > n) return;
    auto it = prev(blocks.upper_bound(p));
    int s = it->first;
    if (s == p) return;
    Block &b = it->second;
    int k = p - s, sz = cnt[b.root];          // k phần tử đầu ở lại khối cũ
    if (!b.desc) {
        int rest = split(b.root, k, 0, SIGMA - 1);          // k nhỏ nhất ở lại
        blocks[p] = {rest, false};
    } else {
        int big = split(b.root, sz - k, 0, SIGMA - 1);      // k lớn nhất đứng đầu
        int small = b.root;
        b.root = big;
        blocks[p] = {small, true};
    }
}

void collect(int v, int l, int r, string &out) {
    if (!v) return;
    if (l == r) { out.append(cnt[v], char('a' + l)); return; }
    int m = (l + r) / 2;
    collect(lc[v], l, m, out);
    collect(rc[v], m + 1, r, out);
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, q;
    cin >> n >> q;
    string s;
    cin >> s;
    for (int i = 1; i <= n; i++) blocks[i] = {build_leaf(0, SIGMA - 1, s[i - 1] - 'a'), false};
    while (q--) {
        int i, j, k;
        cin >> i >> j >> k;
        cut(i, n);
        cut(j + 1, n);
        // Gộp mọi khối nằm trong [i, j] thành một khối.
        auto it = blocks.find(i);
        int root = 0;
        while (it != blocks.end() && it->first <= j) {
            root = merge(root, it->second.root, 0, SIGMA - 1);
            it = blocks.erase(it);
        }
        blocks[i] = {root, k == 0};
    }
    string out;
    for (auto &[start, b] : blocks) {
        string part;
        collect(b.root, 0, SIGMA - 1, part);
        if (b.desc) reverse(part.begin(), part.end());
        out += part;
    }
    cout << out << '\n';
}
