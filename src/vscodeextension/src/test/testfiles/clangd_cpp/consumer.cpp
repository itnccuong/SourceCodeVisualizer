#include "api.hpp"

int consume() {
    demo::Widget widget{3};
    const int first = demo::choose(7);
    const double second = demo::choose(2.5);
    const int templated = demo::twice(11);
    return widget.read() + widget.apply(first) + templated
        + c_add(first, static_cast<int>(second));
}
