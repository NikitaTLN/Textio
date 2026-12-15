---
title: Textio sample
tags: [markdown, sample]
---

# Markdown sample

A paragraph with *emphasis*, **strong text**, ~~strikethrough~~, `inline code`,
a [link](https://commonmark.org), an autolink: https://example.com, and a
[local link](sample.txt) that opens another sample in a new window.

![A crescent moon above two hills](sample-image.svg)

## Lists

- First item
- Second item
  1. Nested one
  2. Nested two

- [x] A finished task
- [ ] An open task

## Quote and code

> Simplicity is the ultimate sophistication.

```js
// Greets one person.
function greet(name) {
  return `Hello, ${name}!`;
}
```

```
A block with no language stays plain.
```

## Table

| Format   | Extension | Rendered by |
|----------|:---------:|------------:|
| Markdown | `.md`     | markdown-it |
| Djot     | `.dj`     | djot        |

## Math

Math is written the way Typst does it. In a line, $a^2 + b^2 = c^2$, and with
spaces inside the dollar signs, as a block:

$ sum_(k=1)^n k = (n(n+1))/2 $

$ f(x) &= integral_0^x sqrt(1 + t^2) dif t \
  &= lim_(n -> oo) vec(x_1, dots.v, x_n) dot mat(a, b; c, d) $

It still costs $5 or $6.

A claim that needs a source.[^1]

---

<!-- A comment that the view doesn't show. -->

[^1]: And here is the source.
