import {FilterOperator} from "../../plugin";
import {compareValue} from "../compare";

const {
    EQUALS,
    NOT_EQUALS,
    CONTAINS,
    NOT_CONTAINS,
    STARTS_WITH,
    ENDS_WITH,
    GREATER_THAN,
    GREATER_THAN_OR_EQ,
    LESS_THAN,
    EMPTY,
    NOT_EMPTY,
    IN,
    NOT_IN,
    EXISTS,
    NOT_EXISTS,
} = FilterOperator;

type CompareCase = {
    // the value found in the event
    value: unknown;
    operator: FilterOperator;
    // the value set in the filter
    filter: unknown;
    expected: boolean;
};

type PresenceCase = CompareCase & {
    name: string;
    // whether the event has the field at all
    present: boolean;
};

// compareValue checks an event value against a filter value with a filter operator.
describe("compareValue", () => {
    // The field is present in the event.
    const compareCases: CompareCase[] = [
        // equals: a list matches any of its values
        {value: "abc", operator: EQUALS, filter: "abc", expected: true},
        {value: "abc", operator: EQUALS, filter: ["abc", "def"], expected: true},
        {value: "bcde", operator: EQUALS, filter: ["abc", "def"], expected: false},
        {value: null, operator: EQUALS, filter: ["abc", "def"], expected: false},

        // not equals: matches when any value differs
        {value: "abc", operator: NOT_EQUALS, filter: "bc", expected: true},
        {value: "abc", operator: NOT_EQUALS, filter: "abc", expected: false},
        {value: "abc", operator: NOT_EQUALS, filter: ["abc", "def"], expected: true},
        {value: "abc", operator: NOT_EQUALS, filter: ["def", "bc"], expected: true},

        // starts with, ends with, contains
        {value: "abc", operator: STARTS_WITH, filter: "ab", expected: true},
        {value: "abc", operator: STARTS_WITH, filter: ["def", "ab"], expected: true},
        {value: "abc", operator: STARTS_WITH, filter: ["bc", "def"], expected: false},
        {value: "abc", operator: ENDS_WITH, filter: "bc", expected: true},
        {value: "abc", operator: ENDS_WITH, filter: ["def", "bc"], expected: true},
        {value: "abc", operator: ENDS_WITH, filter: ["de", "def"], expected: false},
        {value: "abc", operator: CONTAINS, filter: "bc", expected: true},
        {value: "abc", operator: CONTAINS, filter: ["def", "bc"], expected: true},
        {value: "abc", operator: CONTAINS, filter: ["cd", "def"], expected: false},
        {value: "jibrishvalueasjibrish", operator: CONTAINS, filter: ["value"], expected: true},

        // not contains: matches when any value is not contained
        {value: "abc", operator: NOT_CONTAINS, filter: "def", expected: true},
        {value: "abc", operator: NOT_CONTAINS, filter: "bc", expected: false},
        {value: "abc", operator: NOT_CONTAINS, filter: ["bc", "br"], expected: true},
        {value: "value", operator: NOT_CONTAINS, filter: ["jibrish"], expected: true},

        // number comparisons: a list matches when any value matches
        {value: 5, operator: GREATER_THAN, filter: 4, expected: true},
        {value: 5, operator: GREATER_THAN, filter: [4, 2], expected: true},
        {value: 5, operator: GREATER_THAN, filter: [6, 7], expected: false},
        {value: 5, operator: GREATER_THAN_OR_EQ, filter: 5, expected: true},
        {value: 5, operator: GREATER_THAN_OR_EQ, filter: [4, 2], expected: true},
        {value: 5, operator: GREATER_THAN_OR_EQ, filter: [6, 7], expected: false},
        {value: 5, operator: LESS_THAN, filter: 6, expected: true},
        {value: 5, operator: LESS_THAN, filter: [6, 7], expected: true},
        {value: 5, operator: LESS_THAN, filter: [4, 2], expected: false},

        // is empty: null, "" and 0 are empty
        {value: null, operator: EMPTY, filter: null, expected: true},
        {value: "", operator: EMPTY, filter: null, expected: true},
        {value: 0, operator: EMPTY, filter: null, expected: true},
        {value: "abc", operator: EMPTY, filter: null, expected: false},
        {value: "abc", operator: NOT_EMPTY, filter: null, expected: true},
        {value: null, operator: NOT_EMPTY, filter: null, expected: false},
        {value: "", operator: NOT_EMPTY, filter: null, expected: false},
        {value: 0, operator: NOT_EMPTY, filter: null, expected: false},

        // numbers compare with number strings
        {value: 42, operator: EQUALS, filter: "42", expected: true},
        {value: 42.5, operator: EQUALS, filter: "42.5", expected: true},
        {value: 42, operator: EQUALS, filter: "43", expected: false},
        {value: 42, operator: EQUALS, filter: ["42"], expected: true},
        {value: 42, operator: EQUALS, filter: ["43", "42"], expected: true},
        {value: 42, operator: EQUALS, filter: ["43", "44"], expected: false},
        {value: 42, operator: NOT_EQUALS, filter: "43", expected: true},
        {value: 42, operator: NOT_EQUALS, filter: "42", expected: false},
        {value: 42, operator: NOT_EQUALS, filter: ["43", "44"], expected: true},

        // booleans compare with boolean strings and booleans
        {value: true, operator: EQUALS, filter: "true", expected: true},
        {value: true, operator: EQUALS, filter: "false", expected: false},
        {value: false, operator: EQUALS, filter: "false", expected: true},
        {value: false, operator: EQUALS, filter: "true", expected: false},
        {value: true, operator: EQUALS, filter: ["true"], expected: true},
        {value: true, operator: EQUALS, filter: ["false"], expected: false},
        {value: true, operator: NOT_EQUALS, filter: "false", expected: true},
        {value: true, operator: NOT_EQUALS, filter: "true", expected: false},
        {value: true, operator: EQUALS, filter: true, expected: true},
        {value: false, operator: EQUALS, filter: false, expected: true},
        {value: true, operator: EQUALS, filter: false, expected: false},
        {value: true, operator: NOT_EQUALS, filter: false, expected: true},
        {value: true, operator: NOT_EQUALS, filter: true, expected: false},

        // in
        {value: "ios", operator: IN, filter: "ios", expected: true},
        {value: "ios", operator: IN, filter: ["ios", "android"], expected: true},
        {value: "web", operator: IN, filter: ["ios", "android"], expected: false},
        {value: null, operator: IN, filter: ["ios"], expected: false},
        {value: 42, operator: IN, filter: ["41", "42"], expected: true},

        // not in: matches when no value is equal
        {value: "ios", operator: NOT_IN, filter: "android", expected: true},
        {value: "web", operator: NOT_IN, filter: ["ios", "android"], expected: true},
        {value: "ios", operator: NOT_IN, filter: ["ios", "android"], expected: false},
        {value: null, operator: NOT_IN, filter: ["ios"], expected: true},
        {value: 42, operator: NOT_IN, filter: ["42"], expected: false},
        // an unsupported filter value never matches
        {value: "ios", operator: NOT_IN, filter: {}, expected: false},
    ];

    it.each(compareCases)("$value $operator $filter is $expected", ({value, operator, filter, expected}) => {
        expect(compareValue(value, true, filter, operator)).toBe(expected);
    });

    const presenceCases: PresenceCase[] = [
        // exists and not exists only look at whether the field is in the event
        {name: "exists with a value", value: "abc", present: true, operator: EXISTS, filter: null, expected: true},
        {name: "exists with null", value: null, present: true, operator: EXISTS, filter: null, expected: true},
        {name: "exists with an empty string", value: "", present: true, operator: EXISTS, filter: null, expected: true},
        {name: "exists when missing", value: undefined, present: false, operator: EXISTS, filter: null, expected: false},
        {name: "not exists when missing", value: undefined, present: false, operator: NOT_EXISTS, filter: null, expected: true},
        {name: "not exists with null", value: null, present: true, operator: NOT_EXISTS, filter: null, expected: false},

        // other operators compare the value
        {name: "is not empty with null", value: null, present: true, operator: NOT_EMPTY, filter: null, expected: false},
        {name: "not in compares the value", value: "ios", present: true, operator: NOT_IN, filter: ["android"], expected: true},

        // which strings parse as numbers and booleans
        {name: "an empty string is not a number", value: 0, present: true, operator: EQUALS, filter: "", expected: false},
        {name: "an exponent parses as a number", value: 1000, present: true, operator: EQUALS, filter: "1e3", expected: true},
        {name: "hex is not a number", value: 16, present: true, operator: EQUALS, filter: "0x10", expected: false},
        {name: "t parses as true", value: true, present: true, operator: EQUALS, filter: "t", expected: true},
        {name: "yes is not a boolean", value: true, present: true, operator: EQUALS, filter: "yes", expected: false},

        {name: "an unknown operator never matches", value: "abc", present: true, operator: "matches" as FilterOperator, filter: "abc", expected: false},
    ];

    it.each(presenceCases)("$name", ({value, present, operator, filter, expected}) => {
        expect(compareValue(value, present, filter, operator)).toBe(expected);
    });
});
