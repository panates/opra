import { type Validator, validator, vg } from 'valgen';
import { DECODER, ENCODER } from '../../constants.js';
import { SimpleType } from '../simple-type.js';

const _isDateString = vg.isDateString({
  precisionMin: 'tz',
  coerce: true,
});

/**
 * Builds a rule that compares a datetimetz string with `limit` as instants.
 * The strings carry different offsets, so comparing them as text is wrong:
 * `10:30:00+00:00` is later than `12:00:00+03:00`.
 *
 * @param id - The rule id, `isGte` or `isLte`.
 * @param limit - The bound, a datetimetz string.
 * @returns A validator that passes the input on unchanged.
 */
function instantRule(id: 'isGte' | 'isLte', limit: string): Validator {
  const limitTime = Date.parse(limit);
  return validator(id, (input: any, context, _this) => {
    const time = typeof input === 'string' ? Date.parse(input) : NaN;
    if (id === 'isGte' ? time >= limitTime : time <= limitTime) return input;
    context.fail(
      _this,
      `Value must be ${id === 'isGte' ? 'greater' : 'lower'} than or equal to "${limit}"`,
      input,
    );
  });
}

/**
 * Builds the codec of a datetimetz value: the offset is kept as given, and
 * `minValue`/`maxValue` are compared as instants.
 */
function generateCodec(properties: Partial<DateTimeTypeTz>): Validator {
  const fn: Validator = _isDateString;
  const x: Validator[] = [fn];
  if (properties.minValue != null) {
    x.push(instantRule('isGte', fn(properties.minValue)));
  }
  if (properties.maxValue != null) {
    x.push(instantRule('isLte', fn(properties.maxValue)));
  }
  return x.length > 1 ? vg.pipe(x, { returnIndex: 0 }) : fn;
}

@(SimpleType({
  name: 'datetimetz',
  description: 'A full datetime value with time zone information',
  nameMappings: {
    js: 'string',
    json: 'string',
  },
}).Example('2021-04-18T22:30:15+03:00'))
export class DateTimeTypeTz {
  constructor(attributes?: Partial<DateTimeTypeTz>) {
    if (attributes) Object.assign(this, attributes);
  }

  protected [DECODER](properties: Partial<this>): Validator {
    return generateCodec(properties);
  }

  protected [ENCODER](properties: Partial<this>): Validator {
    return generateCodec(properties);
  }

  @SimpleType.Attribute({
    description: 'Minimum value',
  })
  minValue?: string;

  @SimpleType.Attribute({
    description: 'Maximum value',
  })
  maxValue?: string;
}
