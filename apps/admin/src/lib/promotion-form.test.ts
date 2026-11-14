import { describe, expect, it } from 'vitest';
import { savePromotionSchema, type AdminMenu } from '@mp/validation';
import {
  blankForm,
  describeIssuePath,
  describeReward,
  formFromPromotion,
  inputFromForm,
  type PromotionForm,
} from './promotion-form';

const PIZZAS = '11111111-1111-4111-8111-111111111111';
const SIDES = '22222222-2222-4222-8222-222222222222';
const menu = {
  categories: [
    {
      id: PIZZAS,
      slug: 'pizzas',
      name: 'Pizzas',
      description: '',
      isPublished: true,
      sortOrder: 1,
      items: [],
    },
    {
      id: SIDES,
      slug: 'sides',
      name: 'Sides',
      description: '',
      isPublished: true,
      sortOrder: 2,
      items: [],
    },
  ],
  optionGroups: [],
  allergens: [],
  dietaryTags: [],
} as AdminMenu;

const form = (over: Partial<PromotionForm>): PromotionForm => ({
  ...blankForm(),
  name: 'Test',
  ...over,
});
const parse = (f: PromotionForm) => savePromotionSchema.safeParse(inputFromForm(f));

describe('inputFromForm', () => {
  it('builds a valid percentage offer on the whole order', () => {
    const result = parse(form({ percent: '15', maxDiscount: '5' }));
    expect(result.success).toBe(true);
    expect(result.data?.rules.reward).toEqual({
      type: 'percent_off',
      percent: 15,
      scope: { kind: 'order' },
      maxDiscountPence: 500,
    });
  });

  it('builds a 2-for-1 on pizzas on Tuesdays', () => {
    const result = parse(
      form({
        rewardType: 'buy_x_get_y',
        scope: { kind: 'categories', categoryIds: [PIZZAS], itemIds: [] },
        days: [2],
      }),
    );
    expect(result.success).toBe(true);
    expect(result.data?.rules.conditions.daysOfWeek).toEqual([2]);
  });

  it('builds a meal deal with sizes', () => {
    const result = parse(
      form({
        rewardType: 'bundle_price',
        bundlePrice: '24.99',
        slots: [
          {
            label: 'Medium pizzas',
            scope: { kind: 'categories', categoryIds: [PIZZAS], itemIds: [] },
            quantity: '2',
            sizes: 'Medium',
          },
          {
            label: 'Sides',
            scope: { kind: 'categories', categoryIds: [SIDES], itemIds: [] },
            quantity: '2',
            sizes: '',
          },
        ],
      }),
    );
    expect(result.success).toBe(true);
    expect(result.data?.rules.reward).toMatchObject({
      type: 'bundle_price',
      pricePence: 2499,
      slots: [{ variantSlugs: ['medium'] }, { variantSlugs: [] }],
    });
  });

  it('keeps codes only for code-only offers, upper-cased', () => {
    const coded = parse(
      form({ autoApply: false, codes: [{ code: 'pizza10', maxRedemptions: '1' }] }),
    );
    expect(coded.data?.codes).toEqual([{ code: 'PIZZA10', maxRedemptions: 1 }]);
    const auto = parse(form({ autoApply: true, codes: [{ code: 'PIZZA10', maxRedemptions: '' }] }));
    expect(auto.data?.codes).toEqual([]);
  });

  it.each([
    ['a price that is not a price', { rewardType: 'amount_off' as const, amount: 'five' }],
    ['a fractional percentage', { percent: '12.5' }],
    ['a usage limit that is not a whole number', { maxRedemptions: 'lots' }],
    [
      'a category offer with no categories chosen',
      { scope: { kind: 'categories' as const, categoryIds: [], itemIds: [] } },
    ],
    ['only one end of a time window', { timeFrom: '16:00' }],
  ])('lets the schema reject %s', (_name, over) => {
    expect(parse(form(over)).success).toBe(false);
  });
});

describe('formFromPromotion', () => {
  it('round-trips every reward type through the form', () => {
    const forms: Array<Partial<PromotionForm>> = [
      { percent: '20', maxDiscount: '3.50' },
      {
        rewardType: 'amount_off',
        amount: '5',
        scope: { kind: 'categories', categoryIds: [SIDES], itemIds: [] },
      },
      {
        rewardType: 'buy_x_get_y',
        buy: '2',
        get: '1',
        getDiscountPercent: '50',
        scope: { kind: 'categories', categoryIds: [PIZZAS], itemIds: [] },
      },
      {
        rewardType: 'free_item',
        freeQuantity: '1',
        scope: { kind: 'categories', categoryIds: [SIDES], itemIds: [] },
        minSpend: '20',
      },
      { rewardType: 'free_delivery', fulfilment: 'delivery', minSpend: '25' },
    ];
    for (const over of forms) {
      const saved = parse(form(over));
      expect(saved.success).toBe(true);
      const back = formFromPromotion({
        ...saved.data!,
        id: '33333333-3333-4333-8333-333333333333',
        codes: saved.data!.codes,
      });
      expect(parse(back).data).toEqual(saved.data);
    }
  });
});

describe('summaries', () => {
  it('describes offers in plain English', () => {
    expect(
      describeReward(
        { type: 'percent_off', percent: 10, scope: { kind: 'order' }, maxDiscountPence: null },
        menu,
      ),
    ).toBe('10% off the whole order');
    expect(
      describeReward(
        {
          type: 'buy_x_get_y',
          buy: 1,
          get: 1,
          discountPercent: 100,
          scope: { kind: 'categories', categoryIds: [PIZZAS] },
        },
        menu,
      ),
    ).toBe('Buy 1, get 1 free (Pizzas)');
    expect(
      describeReward(
        {
          type: 'bundle_price',
          pricePence: 2499,
          slots: [
            {
              label: 'Pizzas',
              scope: { kind: 'categories', categoryIds: [PIZZAS] },
              quantity: 2,
              variantSlugs: ['medium'],
            },
            {
              label: 'Sides',
              scope: { kind: 'categories', categoryIds: [SIDES] },
              quantity: 2,
              variantSlugs: [],
            },
          ],
        },
        menu,
      ),
    ).toBe('2 × Pizzas (medium) + 2 × Sides for £24.99');
    expect(describeReward({ type: 'free_delivery' }, menu)).toBe('Free delivery');
  });

  it('names the form field behind a schema error', () => {
    expect(describeIssuePath(['rules', 'reward', 'amountPence'])).toBe('Amount');
    expect(describeIssuePath(['rules', 'conditions', 'timeTo'])).toBe('Time of day');
    expect(describeIssuePath(['codes'])).toBe('Codes');
    expect(describeIssuePath(['something'])).toBe('Form');
  });
});
