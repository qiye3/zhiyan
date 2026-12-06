// Latex Suite 1.9.5 内置规则，许可见 vendor/LATEX_SUITE_LICENSE.txt。
export const latexSuiteSnippets = [
  {
    "trigger": "mk",
    "options": "tA",
    "replacement": "$$0$"
  },
  {
    "trigger": "dm",
    "options": "tAw",
    "replacement": "$$\n$0\n$$"
  },
  {
    "trigger": "beg",
    "options": "mA",
    "replacement": "\\begin{$0}\n$1\n\\end{$0}"
  },
  {
    "trigger": "@a",
    "options": "mA",
    "replacement": "\\alpha"
  },
  {
    "trigger": "@b",
    "options": "mA",
    "replacement": "\\beta"
  },
  {
    "trigger": "@g",
    "options": "mA",
    "replacement": "\\gamma"
  },
  {
    "trigger": "@G",
    "options": "mA",
    "replacement": "\\Gamma"
  },
  {
    "trigger": "@d",
    "options": "mA",
    "replacement": "\\delta"
  },
  {
    "trigger": "@D",
    "options": "mA",
    "replacement": "\\Delta"
  },
  {
    "trigger": "@e",
    "options": "mA",
    "replacement": "\\epsilon"
  },
  {
    "trigger": ":e",
    "options": "mA",
    "replacement": "\\varepsilon"
  },
  {
    "trigger": "@z",
    "options": "mA",
    "replacement": "\\zeta"
  },
  {
    "trigger": "@t",
    "options": "mA",
    "replacement": "\\theta"
  },
  {
    "trigger": "@T",
    "options": "mA",
    "replacement": "\\Theta"
  },
  {
    "trigger": ":t",
    "options": "mA",
    "replacement": "\\vartheta"
  },
  {
    "trigger": "@i",
    "options": "mA",
    "replacement": "\\iota"
  },
  {
    "trigger": "@k",
    "options": "mA",
    "replacement": "\\kappa"
  },
  {
    "trigger": "@l",
    "options": "mA",
    "replacement": "\\lambda"
  },
  {
    "trigger": "@L",
    "options": "mA",
    "replacement": "\\Lambda"
  },
  {
    "trigger": "@s",
    "options": "mA",
    "replacement": "\\sigma"
  },
  {
    "trigger": "@S",
    "options": "mA",
    "replacement": "\\Sigma"
  },
  {
    "trigger": "@u",
    "options": "mA",
    "replacement": "\\upsilon"
  },
  {
    "trigger": "@U",
    "options": "mA",
    "replacement": "\\Upsilon"
  },
  {
    "trigger": "@o",
    "options": "mA",
    "replacement": "\\omega"
  },
  {
    "trigger": "@O",
    "options": "mA",
    "replacement": "\\Omega"
  },
  {
    "trigger": "ome",
    "options": "mA",
    "replacement": "\\omega"
  },
  {
    "trigger": "Ome",
    "options": "mA",
    "replacement": "\\Omega"
  },
  {
    "trigger": "text",
    "options": "mA",
    "replacement": "\\text{$0}$1"
  },
  {
    "trigger": "\"",
    "options": "mA",
    "replacement": "\\text{$0}$1"
  },
  {
    "trigger": "sr",
    "options": "mA",
    "replacement": "^{2}"
  },
  {
    "trigger": "cb",
    "options": "mA",
    "replacement": "^{3}"
  },
  {
    "trigger": "rd",
    "options": "mA",
    "replacement": "^{$0}$1"
  },
  {
    "trigger": "_",
    "options": "mA",
    "replacement": "_{$0}$1"
  },
  {
    "trigger": "sts",
    "options": "mA",
    "replacement": "_\\text{$0}"
  },
  {
    "trigger": "sq",
    "options": "mA",
    "replacement": "\\sqrt{ $0 }$1"
  },
  {
    "trigger": "//",
    "options": "mA",
    "replacement": "\\frac{$0}{$1}$2"
  },
  {
    "trigger": "ee",
    "options": "mA",
    "replacement": "e^{ $0 }$1"
  },
  {
    "trigger": "invs",
    "options": "mA",
    "replacement": "^{-1}"
  },
  {
    "trigger": "([A-Za-z])(\\d)",
    "options": "rmA",
    "regex": true,
    "replacement": "[[0]]_{[[1]]}",
    "priority": -1
  },
  {
    "trigger": "([^\\\\])(exp|log|ln)",
    "options": "rmA",
    "regex": true,
    "replacement": "[[0]]\\[[1]]"
  },
  {
    "trigger": "conj",
    "options": "mA",
    "replacement": "^{*}"
  },
  {
    "trigger": "Re",
    "options": "mA",
    "replacement": "\\mathrm{Re}"
  },
  {
    "trigger": "Im",
    "options": "mA",
    "replacement": "\\mathrm{Im}"
  },
  {
    "trigger": "bf",
    "options": "mA",
    "replacement": "\\mathbf{$0}"
  },
  {
    "trigger": "rm",
    "options": "mA",
    "replacement": "\\mathrm{$0}$1"
  },
  {
    "trigger": "([^\\\\])(det)",
    "options": "rmA",
    "regex": true,
    "replacement": "[[0]]\\[[1]]"
  },
  {
    "trigger": "trace",
    "options": "mA",
    "replacement": "\\mathrm{Tr}"
  },
  {
    "trigger": "([a-zA-Z])hat",
    "options": "rmA",
    "regex": true,
    "replacement": "\\hat{[[0]]}"
  },
  {
    "trigger": "([a-zA-Z])bar",
    "options": "rmA",
    "regex": true,
    "replacement": "\\bar{[[0]]}"
  },
  {
    "trigger": "([a-zA-Z])dot",
    "options": "rmA",
    "regex": true,
    "replacement": "\\dot{[[0]]}",
    "priority": -1
  },
  {
    "trigger": "([a-zA-Z])ddot",
    "options": "rmA",
    "regex": true,
    "replacement": "\\ddot{[[0]]}",
    "priority": 1
  },
  {
    "trigger": "([a-zA-Z])tilde",
    "options": "rmA",
    "regex": true,
    "replacement": "\\tilde{[[0]]}"
  },
  {
    "trigger": "([a-zA-Z])und",
    "options": "rmA",
    "regex": true,
    "replacement": "\\underline{[[0]]}"
  },
  {
    "trigger": "([a-zA-Z])vec",
    "options": "rmA",
    "regex": true,
    "replacement": "\\vec{[[0]]}"
  },
  {
    "trigger": "([a-zA-Z]),\\.",
    "options": "rmA",
    "regex": true,
    "replacement": "\\mathbf{[[0]]}"
  },
  {
    "trigger": "([a-zA-Z])\\.,",
    "options": "rmA",
    "regex": true,
    "replacement": "\\mathbf{[[0]]}"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega),\\.",
    "options": "rmA",
    "regex": true,
    "replacement": "\\boldsymbol{\\[[0]]}"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega)\\.,",
    "options": "rmA",
    "regex": true,
    "replacement": "\\boldsymbol{\\[[0]]}"
  },
  {
    "trigger": "hat",
    "options": "mA",
    "replacement": "\\hat{$0}$1"
  },
  {
    "trigger": "bar",
    "options": "mA",
    "replacement": "\\bar{$0}$1"
  },
  {
    "trigger": "dot",
    "options": "mA",
    "replacement": "\\dot{$0}$1",
    "priority": -1
  },
  {
    "trigger": "ddot",
    "options": "mA",
    "replacement": "\\ddot{$0}$1"
  },
  {
    "trigger": "cdot",
    "options": "mA",
    "replacement": "\\cdot"
  },
  {
    "trigger": "tilde",
    "options": "mA",
    "replacement": "\\tilde{$0}$1"
  },
  {
    "trigger": "und",
    "options": "mA",
    "replacement": "\\underline{$0}$1"
  },
  {
    "trigger": "vec",
    "options": "mA",
    "replacement": "\\vec{$0}$1"
  },
  {
    "trigger": "([A-Za-z])_(\\d\\d)",
    "options": "rmA",
    "regex": true,
    "replacement": "[[0]]_{[[1]]}"
  },
  {
    "trigger": "\\\\hat{([A-Za-z])}(\\d)",
    "options": "rmA",
    "regex": true,
    "replacement": "\\hat{[[0]]}_{[[1]]}"
  },
  {
    "trigger": "\\\\vec{([A-Za-z])}(\\d)",
    "options": "rmA",
    "regex": true,
    "replacement": "\\vec{[[0]]}_{[[1]]}"
  },
  {
    "trigger": "\\\\mathbf{([A-Za-z])}(\\d)",
    "options": "rmA",
    "regex": true,
    "replacement": "\\mathbf{[[0]]}_{[[1]]}"
  },
  {
    "trigger": "xnn",
    "options": "mA",
    "replacement": "x_{n}"
  },
  {
    "trigger": "xii",
    "options": "mA",
    "replacement": "x_{i}"
  },
  {
    "trigger": "xjj",
    "options": "mA",
    "replacement": "x_{j}"
  },
  {
    "trigger": "xp1",
    "options": "mA",
    "replacement": "x_{n+1}"
  },
  {
    "trigger": "ynn",
    "options": "mA",
    "replacement": "y_{n}"
  },
  {
    "trigger": "yii",
    "options": "mA",
    "replacement": "y_{i}"
  },
  {
    "trigger": "yjj",
    "options": "mA",
    "replacement": "y_{j}"
  },
  {
    "trigger": "ooo",
    "options": "mA",
    "replacement": "\\infty"
  },
  {
    "trigger": "sum",
    "options": "mA",
    "replacement": "\\sum"
  },
  {
    "trigger": "prod",
    "options": "mA",
    "replacement": "\\prod"
  },
  {
    "trigger": "\\sum",
    "options": "m",
    "replacement": "\\sum_{${0:i}=${1:1}}^{${2:N}} $3"
  },
  {
    "trigger": "\\prod",
    "options": "m",
    "replacement": "\\prod_{${0:i}=${1:1}}^{${2:N}} $3"
  },
  {
    "trigger": "lim",
    "options": "mA",
    "replacement": "\\lim_{ ${0:n} \\to ${1:\\infty} } $2"
  },
  {
    "trigger": "+-",
    "options": "mA",
    "replacement": "\\pm"
  },
  {
    "trigger": "-+",
    "options": "mA",
    "replacement": "\\mp"
  },
  {
    "trigger": "...",
    "options": "mA",
    "replacement": "\\dots"
  },
  {
    "trigger": "nabl",
    "options": "mA",
    "replacement": "\\nabla"
  },
  {
    "trigger": "del",
    "options": "mA",
    "replacement": "\\nabla"
  },
  {
    "trigger": "xx",
    "options": "mA",
    "replacement": "\\times"
  },
  {
    "trigger": "**",
    "options": "mA",
    "replacement": "\\cdot"
  },
  {
    "trigger": "para",
    "options": "mA",
    "replacement": "\\parallel"
  },
  {
    "trigger": "===",
    "options": "mA",
    "replacement": "\\equiv"
  },
  {
    "trigger": "!=",
    "options": "mA",
    "replacement": "\\neq"
  },
  {
    "trigger": ">=",
    "options": "mA",
    "replacement": "\\geq"
  },
  {
    "trigger": "<=",
    "options": "mA",
    "replacement": "\\leq"
  },
  {
    "trigger": ">>",
    "options": "mA",
    "replacement": "\\gg"
  },
  {
    "trigger": "<<",
    "options": "mA",
    "replacement": "\\ll"
  },
  {
    "trigger": "simm",
    "options": "mA",
    "replacement": "\\sim"
  },
  {
    "trigger": "sim=",
    "options": "mA",
    "replacement": "\\simeq"
  },
  {
    "trigger": "prop",
    "options": "mA",
    "replacement": "\\propto"
  },
  {
    "trigger": "<->",
    "options": "mA",
    "replacement": "\\leftrightarrow "
  },
  {
    "trigger": "->",
    "options": "mA",
    "replacement": "\\to"
  },
  {
    "trigger": "!>",
    "options": "mA",
    "replacement": "\\mapsto"
  },
  {
    "trigger": "=>",
    "options": "mA",
    "replacement": "\\implies"
  },
  {
    "trigger": "=<",
    "options": "mA",
    "replacement": "\\impliedby"
  },
  {
    "trigger": "and",
    "options": "mA",
    "replacement": "\\cap"
  },
  {
    "trigger": "orr",
    "options": "mA",
    "replacement": "\\cup"
  },
  {
    "trigger": "inn",
    "options": "mA",
    "replacement": "\\in"
  },
  {
    "trigger": "notin",
    "options": "mA",
    "replacement": "\\not\\in"
  },
  {
    "trigger": "\\\\\\",
    "options": "mA",
    "replacement": "\\setminus"
  },
  {
    "trigger": "sub=",
    "options": "mA",
    "replacement": "\\subseteq"
  },
  {
    "trigger": "sup=",
    "options": "mA",
    "replacement": "\\supseteq"
  },
  {
    "trigger": "eset",
    "options": "mA",
    "replacement": "\\emptyset"
  },
  {
    "trigger": "set",
    "options": "mA",
    "replacement": "\\{ $0 \\}$1"
  },
  {
    "trigger": "e\\xi sts",
    "options": "mA",
    "replacement": "\\exists",
    "priority": 1
  },
  {
    "trigger": "LL",
    "options": "mA",
    "replacement": "\\mathcal{L}"
  },
  {
    "trigger": "HH",
    "options": "mA",
    "replacement": "\\mathcal{H}"
  },
  {
    "trigger": "CC",
    "options": "mA",
    "replacement": "\\mathbb{C}"
  },
  {
    "trigger": "RR",
    "options": "mA",
    "replacement": "\\mathbb{R}"
  },
  {
    "trigger": "ZZ",
    "options": "mA",
    "replacement": "\\mathbb{Z}"
  },
  {
    "trigger": "NN",
    "options": "mA",
    "replacement": "\\mathbb{N}"
  },
  {
    "trigger": "([^\\\\])(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega)",
    "options": "rmA",
    "regex": true,
    "replacement": "[[0]]\\[[1]]"
  },
  {
    "trigger": "([^\\\\])(parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx)",
    "options": "rmA",
    "regex": true,
    "replacement": "[[0]]\\[[1]]"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx|leq|geq|neq|gg|ll|equiv|sim|propto|rightarrow|leftarrow|Rightarrow|Leftarrow|leftrightarrow|to|mapsto|cap|cup|in|sum|prod|exp|ln|log|det|dots|vdots|ddots|pm|mp|int|iint|iiint|oint)([A-Za-z])",
    "options": "rmA",
    "regex": true,
    "replacement": "\\[[0]] [[1]]"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx) sr",
    "options": "rmA",
    "regex": true,
    "replacement": "\\[[0]]^{2}"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx) cb",
    "options": "rmA",
    "regex": true,
    "replacement": "\\[[0]]^{3}"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx) rd",
    "options": "rmA",
    "regex": true,
    "replacement": "\\[[0]]^{$0}$1"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx) hat",
    "options": "rmA",
    "regex": true,
    "replacement": "\\hat{\\[[0]]}"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx) dot",
    "options": "rmA",
    "regex": true,
    "replacement": "\\dot{\\[[0]]}"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx) bar",
    "options": "rmA",
    "regex": true,
    "replacement": "\\bar{\\[[0]]}"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx) vec",
    "options": "rmA",
    "regex": true,
    "replacement": "\\vec{\\[[0]]}"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx) tilde",
    "options": "rmA",
    "regex": true,
    "replacement": "\\tilde{\\[[0]]}"
  },
  {
    "trigger": "\\\\(alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|vartheta|Theta|iota|kappa|lambda|Lambda|mu|nu|xi|omicron|pi|rho|varrho|sigma|Sigma|tau|upsilon|Upsilon|phi|varphi|Phi|chi|psi|omega|Omega|parallel|perp|partial|nabla|hbar|ell|infty|oplus|ominus|otimes|oslash|square|star|dagger|vee|wedge|subseteq|subset|supseteq|supset|emptyset|exists|nexists|forall|implies|impliedby|iff|setminus|neg|lor|land|bigcup|bigcap|cdot|times|simeq|approx) und",
    "options": "rmA",
    "regex": true,
    "replacement": "\\underline{\\[[0]]}"
  },
  {
    "trigger": "par",
    "options": "m",
    "replacement": "\\frac{ \\partial ${0:y} }{ \\partial ${1:x} } $2"
  },
  {
    "trigger": "pa([A-Za-z])([A-Za-z])",
    "options": "rm",
    "regex": true,
    "replacement": "\\frac{ \\partial [[0]] }{ \\partial [[1]] } "
  },
  {
    "trigger": "ddt",
    "options": "mA",
    "replacement": "\\frac{d}{dt} "
  },
  {
    "trigger": "([^\\\\])int",
    "options": "mA",
    "regex": true,
    "replacement": "[[0]]\\int",
    "priority": -1
  },
  {
    "trigger": "\\int",
    "options": "m",
    "replacement": "\\int $0 \\, d${1:x} $2"
  },
  {
    "trigger": "dint",
    "options": "mA",
    "replacement": "\\int_{${0:0}}^{${1:1}} $2 \\, d${3:x} $4"
  },
  {
    "trigger": "oint",
    "options": "mA",
    "replacement": "\\oint"
  },
  {
    "trigger": "iint",
    "options": "mA",
    "replacement": "\\iint"
  },
  {
    "trigger": "iiint",
    "options": "mA",
    "replacement": "\\iiint"
  },
  {
    "trigger": "oinf",
    "options": "mA",
    "replacement": "\\int_{0}^{\\infty} $0 \\, d${1:x} $2"
  },
  {
    "trigger": "infi",
    "options": "mA",
    "replacement": "\\int_{-\\infty}^{\\infty} $0 \\, d${1:x} $2"
  },
  {
    "trigger": "([^\\\\])(arcsin|sin|arccos|cos|arctan|tan|csc|sec|cot)",
    "options": "rmA",
    "regex": true,
    "replacement": "[[0]]\\[[1]]"
  },
  {
    "trigger": "\\\\(arcsin|sin|arccos|cos|arctan|tan|csc|sec|cot)([A-Za-gi-z])",
    "options": "rmA",
    "regex": true,
    "replacement": "\\[[0]] [[1]]"
  },
  {
    "trigger": "\\\\(sinh|cosh|tanh|coth)([A-Za-z])",
    "options": "rmA",
    "regex": true,
    "replacement": "\\[[0]] [[1]]"
  },
  {
    "trigger": "U",
    "options": "mA",
    "replacement": "\\underbrace{ ${VISUAL} }_{ $0 }"
  },
  {
    "trigger": "O",
    "options": "mA",
    "replacement": "\\overbrace{ ${VISUAL} }^{ $0 }"
  },
  {
    "trigger": "B",
    "options": "mA",
    "replacement": "\\underset{ $0 }{ ${VISUAL} }"
  },
  {
    "trigger": "C",
    "options": "mA",
    "replacement": "\\cancel{ ${VISUAL} }"
  },
  {
    "trigger": "K",
    "options": "mA",
    "replacement": "\\cancelto{ $0 }{ ${VISUAL} }"
  },
  {
    "trigger": "S",
    "options": "mA",
    "replacement": "\\sqrt{ ${VISUAL} }"
  },
  {
    "trigger": "kbt",
    "options": "mA",
    "replacement": "k_{B}T"
  },
  {
    "trigger": "msun",
    "options": "mA",
    "replacement": "M_{\\odot}"
  },
  {
    "trigger": "dag",
    "options": "mA",
    "replacement": "^{\\dagger}"
  },
  {
    "trigger": "o+",
    "options": "mA",
    "replacement": "\\oplus "
  },
  {
    "trigger": "ox",
    "options": "mA",
    "replacement": "\\otimes "
  },
  {
    "trigger": "bra",
    "options": "mA",
    "replacement": "\\bra{$0} $1"
  },
  {
    "trigger": "ket",
    "options": "mA",
    "replacement": "\\ket{$0} $1"
  },
  {
    "trigger": "brk",
    "options": "mA",
    "replacement": "\\braket{ $0 | $1 } $2"
  },
  {
    "trigger": "outer",
    "options": "mA",
    "replacement": "\\ket{${0:\\psi}} \\bra{${0:\\psi}} $1"
  },
  {
    "trigger": "pu",
    "options": "mA",
    "replacement": "\\pu{ $0 }"
  },
  {
    "trigger": "cee",
    "options": "mA",
    "replacement": "\\ce{ $0 }"
  },
  {
    "trigger": "he4",
    "options": "mA",
    "replacement": "{}^{4}_{2}He "
  },
  {
    "trigger": "he3",
    "options": "mA",
    "replacement": "{}^{3}_{2}He "
  },
  {
    "trigger": "iso",
    "options": "mA",
    "replacement": "{}^{${0:4}}_{${1:2}}${2:He}"
  },
  {
    "trigger": "pmat",
    "options": "MA",
    "replacement": "\\begin{pmatrix}\n$0\n\\end{pmatrix}"
  },
  {
    "trigger": "bmat",
    "options": "MA",
    "replacement": "\\begin{bmatrix}\n$0\n\\end{bmatrix}"
  },
  {
    "trigger": "Bmat",
    "options": "MA",
    "replacement": "\\begin{Bmatrix}\n$0\n\\end{Bmatrix}"
  },
  {
    "trigger": "vmat",
    "options": "MA",
    "replacement": "\\begin{vmatrix}\n$0\n\\end{vmatrix}"
  },
  {
    "trigger": "Vmat",
    "options": "MA",
    "replacement": "\\begin{Vmatrix}\n$0\n\\end{Vmatrix}"
  },
  {
    "trigger": "matrix",
    "options": "MA",
    "replacement": "\\begin{matrix}\n$0\n\\end{matrix}"
  },
  {
    "trigger": "pmat",
    "options": "nA",
    "replacement": "\\begin{pmatrix}$0\\end{pmatrix}"
  },
  {
    "trigger": "bmat",
    "options": "nA",
    "replacement": "\\begin{bmatrix}$0\\end{bmatrix}"
  },
  {
    "trigger": "Bmat",
    "options": "nA",
    "replacement": "\\begin{Bmatrix}$0\\end{Bmatrix}"
  },
  {
    "trigger": "vmat",
    "options": "nA",
    "replacement": "\\begin{vmatrix}$0\\end{vmatrix}"
  },
  {
    "trigger": "Vmat",
    "options": "nA",
    "replacement": "\\begin{Vmatrix}$0\\end{Vmatrix}"
  },
  {
    "trigger": "matrix",
    "options": "nA",
    "replacement": "\\begin{matrix}$0\\end{matrix}"
  },
  {
    "trigger": "cases",
    "options": "mA",
    "replacement": "\\begin{cases}\n$0\n\\end{cases}"
  },
  {
    "trigger": "align",
    "options": "mA",
    "replacement": "\\begin{align}\n$0\n\\end{align}"
  },
  {
    "trigger": "array",
    "options": "mA",
    "replacement": "\\begin{array}\n$0\n\\end{array}"
  },
  {
    "trigger": "avg",
    "options": "mA",
    "replacement": "\\langle $0 \\rangle $1"
  },
  {
    "trigger": "norm",
    "options": "mA",
    "replacement": "\\lvert $0 \\rvert $1",
    "priority": 1
  },
  {
    "trigger": "Norm",
    "options": "mA",
    "replacement": "\\lVert $0 \\rVert $1",
    "priority": 1
  },
  {
    "trigger": "ceil",
    "options": "mA",
    "replacement": "\\lceil $0 \\rceil $1"
  },
  {
    "trigger": "floor",
    "options": "mA",
    "replacement": "\\lfloor $0 \\rfloor $1"
  },
  {
    "trigger": "mod",
    "options": "mA",
    "replacement": "|$0|$1"
  },
  {
    "trigger": "(",
    "options": "mA",
    "replacement": "(${VISUAL})"
  },
  {
    "trigger": "[",
    "options": "mA",
    "replacement": "[${VISUAL}]"
  },
  {
    "trigger": "{",
    "options": "mA",
    "replacement": "{${VISUAL}}"
  },
  {
    "trigger": "(",
    "options": "mA",
    "replacement": "($0)$1"
  },
  {
    "trigger": "{",
    "options": "mA",
    "replacement": "{$0}$1"
  },
  {
    "trigger": "[",
    "options": "mA",
    "replacement": "[$0]$1"
  },
  {
    "trigger": "lr(",
    "options": "mA",
    "replacement": "\\left( $0 \\right) $1"
  },
  {
    "trigger": "lr{",
    "options": "mA",
    "replacement": "\\left\\{ $0 \\right\\} $1"
  },
  {
    "trigger": "lr[",
    "options": "mA",
    "replacement": "\\left[ $0 \\right] $1"
  },
  {
    "trigger": "lr|",
    "options": "mA",
    "replacement": "\\left| $0 \\right| $1"
  },
  {
    "trigger": "lra",
    "options": "mA",
    "replacement": "\\left< $0 \\right> $1"
  },
  {
    "trigger": "tayl",
    "options": "mA",
    "replacement": "${0:f}(${1:x} + ${2:h}) = ${0:f}(${1:x}) + ${0:f}'(${1:x})${2:h} + ${0:f}''(${1:x}) \\frac{${2:h}^{2}}{2!} + \\dots$3"
  },
  {
    "trigger": "iden(\\d)",
    "options": "mA",
    "regex": true,
    "transform": "identity"
  }
];
