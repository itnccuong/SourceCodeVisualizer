#pragma once

#include "c_api.h"

namespace demo {

template<class T>
concept Addable = requires(T value) { value + value; };

template<Addable T>
T twice(T value) {
    return value + value;
}

struct Widget {
    int value;
    explicit Widget(int initial) : value{initial} {}
    int read() const;
    int apply(int amount) const;
};

int choose(int value);
double choose(double value);
int drive(int value);

} // namespace demo
