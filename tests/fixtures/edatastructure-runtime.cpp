#include "../../lib/edatastructure/include/yc_edatastructure.hpp"
#include <cassert>
using namespace ycds;
int main() {
    Node n;
    assert(n.put(L"k", value(1.0L), false));
    Tree multi;
    assert(multi.insert(n, -1, 2));
    assert(multi.insert(n, -1, 2));
    assert(multi.insert(n, -1, 2));
    assert(multi.select(1) && multi.insert(n, -1, 2));
    assert(multi.depth() == 3);
    Tree bst;
    assert(bst.insert(n, 5, 1) && bst.insert(n, 2, 1) && bst.insert(n, 8, 1));
    assert(bst.depth() == 2);
    assert(bst.clear() && bst.depth() == 0);
}
