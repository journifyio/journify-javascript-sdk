import { toMinorUnits } from "../utils";

describe("OpenAI Pixel utils", () => {
  describe("toMinorUnits", () => {
    it.each([
      [0, "USD", 0],
      [0, "JPY", 0],
      ["0", "KWD", 0],
      [19.99, "USD", 1999],
      ["7.875", "KWD", 7875],
      [7.875, "USD", 788],
      [123.45678, "CLF", 1234568],
      [123.4, "JPY", 123],
      ["19.99", "SAR", 1999],
      ["+00019.99", "USD", 1999],
      [".125", "USD", 12],
      ["1.245", "USD", 124],
      ["1.255", "USD", 126],
      ["1.24501", "USD", 125],
      ["1.24499", "USD", 124],
      ["9.995", "USD", 1000],
      ["999.5", "JPY", 1000],
      ["998.5", "JPY", 998],
      ["7.8745", "KWD", 7874],
      ["7.8755", "KWD", 7876],
      ["1.23445", "CLF", 12344],
      ["1.23455", "CLF", 12346],
      ["-1.245", "USD", -124],
      ["-1.255", "USD", -126],
      ["-9.995", "USD", -1000],
      ["-0.005", "USD", 0],
      ["-0", "USD", 0],
      ["90071992547409.91", "USD", Number.MAX_SAFE_INTEGER],
      ["-90071992547409.91", "USD", Number.MIN_SAFE_INTEGER],
      ["90071992547409.914", "USD", Number.MAX_SAFE_INTEGER],
      ["90071992547409.905", "USD", 9007199254740990],
      ["9007199254740991", "JPY", Number.MAX_SAFE_INTEGER],
      ["0009007199254740991.0", "JPY", Number.MAX_SAFE_INTEGER],
    ])("normalizes %p %s to %p", (value, currency, expected) => {
      expect(toMinorUnits(value, currency)).toBe(expected);
    });

    it.each([
      [12.34, undefined],
      [12.34, null],
      [12.34, ""],
      [12.34, "   "],
      [12.34, "XXX"],
      ["abc", "USD"],
      [null, "USD"],
      [undefined, "USD"],
      ["90071992547409.915", "USD"],
      ["-90071992547409.915", "USD"],
      ["90071992547409.92", "USD"],
      ["-90071992547409.92", "USD"],
      ["999999999999999999999999999.99", "USD"],
      ["1e3", "USD"],
      [NaN, "USD"],
      [Infinity, "USD"],
    ])(
      "returns the original value for %p with currency %p",
      (value, currency) => {
        expect(toMinorUnits(value, currency)).toBe(value);
      }
    );
  });
});
