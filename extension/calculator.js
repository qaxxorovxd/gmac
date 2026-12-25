/* exported calculate */
'use strict';

const FUNCTIONS = {
    sqrt: Math.sqrt,
    abs: Math.abs,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    ln: Math.log,
    log: Math.log10,
    round: Math.round,
    floor: Math.floor,
    ceil: Math.ceil,
};

const CONSTANTS = {
    pi: Math.PI,
    'π': Math.PI,
    e: Math.E,
};

const TOKEN = /\s*(?:(\d+(?:\.\d*)?|\.\d+)|([a-zπ]+)|(\*\*|[-+*/^%()]))/iy;

function tokenize(text) {
    const tokens = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < text.length) {
        const match = TOKEN.exec(text);
        if (!match)
            throw new SyntaxError('Unexpected character');
        const [, number, name, operator] = match;
        if (number !== undefined)
            tokens.push({ type: 'number', value: parseFloat(number) });
        else if (name !== undefined)
            tokens.push({ type: 'name', value: name.toLowerCase() });
        else
            tokens.push({ type: 'operator', value: operator === '**' ? '^' : operator });
    }
    return tokens;
}

/** Recursive descent parser, so that no typed text is ever run as code. */
class Parser {
    constructor(tokens) {
        this._tokens = tokens;
        this._position = 0;
    }

    parse() {
        const value = this._sum();
        if (this._position < this._tokens.length)
            throw new SyntaxError('Unexpected token');
        return value;
    }

    _is(operator) {
        const token = this._tokens[this._position];
        return token?.type === 'operator' && token.value === operator;
    }

    _accept(operator) {
        if (!this._is(operator))
            return false;
        this._position++;
        return true;
    }

    _sum() {
        let value = this._product();
        for (;;) {
            if (this._accept('+'))
                value += this._product();
            else if (this._accept('-'))
                value -= this._product();
            else
                return value;
        }
    }

    _product() {
        let value = this._sign();
        for (;;) {
            if (this._accept('*'))
                value *= this._sign();
            else if (this._accept('/'))
                value /= this._sign();
            else if (this._startsOperand())
                value *= this._power(); // 2(3+4), 2pi
            else
                return value;
        }
    }

    _startsOperand() {
        const token = this._tokens[this._position];
        return token?.type === 'name' || this._is('(');
    }

    _sign() {
        if (this._accept('-'))
            return -this._sign();
        if (this._accept('+'))
            return this._sign();
        return this._power();
    }

    _power() {
        const base = this._percent();
        return this._accept('^') ? Math.pow(base, this._sign()) : base;
    }

    _percent() {
        let value = this._operand();
        while (this._accept('%'))
            value /= 100;
        return value;
    }

    _operand() {
        if (this._accept('(')) {
            const value = this._sum();
            if (!this._accept(')'))
                throw new SyntaxError('Missing )');
            return value;
        }

        const token = this._tokens[this._position++];
        if (token?.type === 'number')
            return token.value;
        if (token?.type === 'name') {
            if (Object.hasOwnProperty.call(CONSTANTS, token.value))
                return CONSTANTS[token.value];
            if (Object.hasOwnProperty.call(FUNCTIONS, token.value) && this._is('('))
                return FUNCTIONS[token.value](this._operand());
        }
        throw new SyntaxError('Expected a value');
    }
}

/**
 * @param {string} text - what the user typed
 * @returns {?string} the result, or null if the text is not a calculation
 */
function calculate(text) {
    const expression = text
        .replace(/^\s*=|=\s*$/g, '')
        .replace(/[×·]/g, '*')
        .replace(/[÷:]/g, '/')
        .replace(/−/g, '-')
        .replace(/(\d),(\d)/g, '$1.$2')
        .replace(/(\d)\s*x\s*(?=[\d(])/gi, '$1*')
        .trim();

    // A plain number or word is a search, not a calculation.
    const hasOperator = /[-+*/^%(]/.test(expression.slice(1));
    const hasFactor = /^[\d.]+\s*(pi|π)$/i.test(expression);
    if (!/\d|pi|π/i.test(expression) || !(hasOperator || hasFactor))
        return null;

    try {
        const value = new Parser(tokenize(expression)).parse();
        if (!Number.isFinite(value))
            return null;
        // Hide binary rounding noise such as 0.30000000000000004.
        return String(Number(value.toPrecision(12)));
    } catch (e) {
        return null;
    }
}
