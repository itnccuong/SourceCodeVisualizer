#include "api.hpp"

int demo::Widget::read() const {
    return value;
}

int demo::Widget::apply(int amount) const {
    auto owned = [seed = value](int n) {
        auto nested = [seed](int item) { return seed + item; };
        return nested(n);
    };
    return owned(amount);
}

int demo::choose(int value) {
    return value + 1;
}

double demo::choose(double value) {
    return value + 0.5;
}

int demo::drive(int value) {
    Widget local{value};
    return local.apply(choose(value));
}
