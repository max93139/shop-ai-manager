/** Ukrainian, Russian and English words for what the catalogue stores as free, mostly English text. */

/** Adjective endings of hard stems, so that "біл" matches "біла" but not "біля" or "більше". */
const HARD = '(ий|ій|а|е|і|у|ої|ого|ому|ом|им|ім|ою|их|іх|ими|ый|ая|ое|ые|ие|ой|ей|ую|ым|ыми|ых)';
/** Endings of the soft stem "син", so that it does not match "сина" or "сину" (a son). */
const SOFT = '(ій|я|є|і|ю|ьої|ього|ьому|ьою|ім|іх|іми|ий|яя|ее|ие|ей|юю|им|их|ими|его|ему|ем)';

const adjective = (ending: string, stems: string, values: string[]) => ({
  pattern: new RegExp(`^(${stems})${ending}$`),
  values,
});
const colour = (stems: string, ...values: string[]) => adjective(HARD, stems, values);
const softColour = (stems: string, ...values: string[]) => adjective(SOFT, stems, values);

/** Lowercase colour names as the database may hold them; "Wite" is a typo that exists there. */
export const COLOURS = [
  colour('чорн|черн', 'black'),
  colour('біл|бел', 'white', 'wite'),
  softColour('син', 'blue', 'navy'),
  colour('блакитн|голуб', 'blue'),
  colour('оливков', 'olive'),
  colour('зелен', 'green'),
  colour('сір|сер', 'grey', 'gray'),
  colour('бежев', 'beige'),
  colour('коричнев', 'brown'),
  colour('бордов', 'burgundy'),
  colour('кремов|молочн', 'cream'),
  colour('червон|красн', 'red'),
  colour('верблюж', 'camel'),
  colour('графітов|графитов|антрацитов', 'charcoal'),
  { pattern: /^(хакі|хаки|khaki)$/, values: ['khaki'] },
  { pattern: /^(white|wite)$/, values: ['white', 'wite'] },
  { pattern: /^(grey|gray)$/, values: ['grey', 'gray'] },
  ...['black', 'blue', 'navy', 'olive', 'green', 'beige', 'brown', 'burgundy', 'cream', 'red', 'camel', 'charcoal'].map(
    (name) => ({ pattern: new RegExp(`^${name}$`), values: [name] }),
  ),
];

const CATEGORY_LABELS = new Map([
  ['outerwear', 'Верхній одяг'],
  ['footwear', 'Взуття'],
  ['headwear', 'Головні убори'],
  ['knitwear', 'Трикотаж'],
  ['shirts', 'Сорочки'],
  ['trousers', 'Штани'],
  ['dresses', 'Сукні'],
  ['belts', 'Ремені'],
  ['bags', 'Сумки'],
  ['accessories', 'Аксесуари'],
  ['other', 'Інше'],
  ['apparel', 'Одяг'],
  ['clothing', 'Одяг'],
  ['dress', 'Сукні'],
  ['shirt', 'Сорочки'],
  ['tshirts', 'Футболки'],
  ['tshirt', 'Футболки'],
  ['pants', 'Штани'],
  ['trouser', 'Штани'],
  ['jeans', 'Джинси'],
  ['shorts', 'Шорти'],
  ['hoodie', 'Худі'],
  ['hoodies', 'Худі'],
  ['sweatshirt', 'Світшоти'],
  ['sweatshirts', 'Світшоти'],
  ['jacket', 'Куртки'],
  ['jackets', 'Куртки'],
  ['coat', 'Пальта'],
  ['coats', 'Пальта'],
  ['suit', 'Костюми'],
  ['suits', 'Костюми'],
  ['shoes', 'Взуття'],
  ['sneakers', 'Кросівки'],
  ['boots', 'Черевики'],
  ['bag', 'Сумки'],
  ['general', 'Загальне'],
]);

/** The Ukrainian name of a stored category, worded as in the admin panel; an unknown one stays as stored. */
export const categoryLabel = (name: string): string => CATEGORY_LABELS.get(name.trim().toLowerCase()) ?? name;

export interface KindRule {
  pattern: RegExp;
  categories: string[];
  /** Forms to look for in product names; empty when the word means the whole category. */
  names: string[];
}

const category = (pattern: RegExp, name: string): KindRule => ({ pattern, categories: [name], names: [] });
const item = (pattern: RegExp, categories: string[], ...names: string[]): KindRule => ({ pattern, categories, names });

export const KINDS: KindRule[] = [
  category(/^(взутт|обув|footwear|shoes)/, 'Footwear'),
  category(/^(куртк|курток|курточ|верхн|outerwear|jacket)/, 'Outerwear'),
  category(/^(штан|брюк|брюч|trousers|pants)/, 'Trousers'),
  category(/^(убор|headwear)/, 'Headwear'),
  category(/^(сорочк|сорочок|рубашк|рубашек|shirt)/, 'Shirts'),
  category(/^(трикотаж|knitwear)/, 'Knitwear'),
  item(/^(кросівк|кросівок|кроссовк|кроссовок|кросовк|кросовок|sneaker)/, ['Footwear'], 'кросівки', 'кроссовки', 'sneakers'),
  item(/^кед(и|ы|ів|ов)?$/, ['Footwear'], 'кеди', 'кеды', 'sneakers'),
  item(/^(черевик|ботинк|ботинок|boot)/, ['Footwear'], 'черевики', 'ботинки', 'boots'),
  item(/^(туфл|туфел)/, ['Footwear'], 'туфлі', 'туфли'),
  item(/^пальт/, ['Outerwear'], 'пальто', 'coat'),
  item(/^(парка|парку|парки|parka)$/, ['Outerwear'], 'парка', 'parka'),
  item(/^пуховик/, ['Outerwear'], 'пуховик', 'puffer'),
  item(/^(джинс|джинси|джинсы|джинсів|джинсов|джинсам|jeans)$/, ['Trousers'], 'джинси', 'джинсы', 'jeans'),
  item(/^(футболк|футболок|футболоч)/, ['Shirts', 'Knitwear'], 'футболка', 't shirt'),
  item(/^(худі|худи|hoodie)$/, ['Knitwear', 'Outerwear', 'Shirts'], 'худі', 'худи', 'hoodie'),
  item(/^(светр|светер|свитер|sweater)/, ['Knitwear'], 'светр', 'свитер', 'sweater'),
  item(/^(кепк|кепок|бейсболк)/, ['Headwear'], 'кепка', 'бейсболка', 'cap'),
  item(/^(шапк|шапок|beanie)/, ['Headwear'], 'шапка', 'beanie'),
];

/** Words that say nothing about the product and must not be compared with names. */
export const STOP_WORDS = new Set(
  (
    'що чи як яка який яке які для мені мене нас вас вам або будь ласка можна хочу треба потрібен потрібна потрібні ' +
    'ніж чем шукаю покажіть покажи порадьте щось якісь цей під без про при темно світло колір кольору кольором ' +
    'что как какая какой какие или мне меня нам это эти хочу нужно нужен нужна нужны ищу покажите посоветуйте ' +
    'пожалуйста есть цвет цвета цветом светло привіт привет добрий добрый день вечір вечер доброго дякую спасибо ' +
    'скільки сколько коштує коштують стоит стоят ціна цена цін магазин магазині магазине товар товари товары ' +
    'розмір розміру розміром розміри размер размера размером размеры size the and for with'
  ).split(' '),
);
