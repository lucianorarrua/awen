// The Chemical History of a Candle (Michael Faraday, 1861), lecture I. Public domain, from Project Gutenberg #14474.
// The Spanish lines, the meanings and the pronunciations are samples written for this prototype. So are the drawings, the
// table and the last paragraph, which has an image (◊) inside a sentence.
window.BOOK = {
  book: "The Chemical History of a Candle",
  binding: "ruled",
  part: "Lecture",
  number: 1,
  title: "A Candle: the Flame",
  missing: { number: 2, title: "Brightness of the Flame" },
  paragraphs: [
    [
      ["But we must speak of candles as they are in commerce.", "Pero debemos hablar de las velas tal como se venden."],
      ["Here are a couple of candles commonly called dips.", "Aquí hay un par de velas de las que se suelen llamar velas de inmersión."],
      ["They are made of lengths of cotton cut off, hung up by a loop, dipped into melted tallow, taken out again and cooled, then re-dipped until there is an accumulation of tallow round the cotton.", "Se hacen con trozos de algodón cortados, colgados de un lazo, sumergidos en sebo derretido, retirados y enfriados, y vueltos a sumergir hasta que el sebo se acumula alrededor del algodón."],
    ],
    [
      ["A candle, you know, is not now a greasy thing like an ordinary tallow candle, but a clean thing, and you may almost scrape off and pulverise the drops which fall from it without soiling anything.", "Como saben, una vela ya no es una cosa grasienta como la vela de sebo común, sino algo limpio, y casi se pueden raspar y pulverizar las gotas que caen de ella sin ensuciar nada."],
      ["The fat or tallow is first boiled with quick-lime, and made into a soap, and then the soap is decomposed by sulphuric acid, which takes away the lime, and leaves the fat re-arranged as stearic acid, whilst a quantity of glycerin is produced at the same time.", "Primero se hierve la grasa o el sebo con cal viva y se convierte en jabón; después el ácido sulfúrico descompone el jabón, se lleva la cal y deja la grasa reordenada como ácido esteárico, mientras se produce a la vez cierta cantidad de glicerina."],
      ["Glycerin—absolutely a sugar, or a substance similar to sugar—comes out of the tallow in this chemical change.", "La glicerina, que es del todo un azúcar o una sustancia parecida al azúcar, sale del sebo en este cambio químico."],
      ["The oil is then pressed out of it; and you see here this series of pressed cakes, shewing how beautifully the impurities are carried out by the oily part as the pressure goes on increasing, and at last you have left that substance which is melted, and cast into candles as here represented.", "Luego se le extrae el aceite a presión; y aquí ven esta serie de panes prensados, que muestran qué bien arrastra las impurezas la parte aceitosa a medida que aumenta la presión, hasta que al final queda la sustancia que se funde y se moldea en velas como las que ven aquí."],
    ],
    [
      ["And how are these candles made?", "¿Y cómo se hacen estas velas?"],
      ["I have told you about dips, and I will shew you how moulds are made.", "Ya les hablé de las velas de inmersión, y ahora les mostraré cómo se hacen las de molde."],
      ["Let us imagine any of these candles to be made of materials which can be cast.", "Imaginemos que cualquiera de estas velas está hecha de materiales que se pueden moldear."],
      ["“Cast!” you say.", "«¡Moldear!», dirán ustedes."],
      ["“Why, a candle is a thing that melts; and surely if you can melt it, you can cast it.”", "«Pero si una vela es algo que se derrite; y si se puede derretir, seguro que se puede moldear»."],
      ["Not so.", "No es así."],
      ["Candles cannot always be cast.", "Las velas no siempre se pueden moldear."],
      ["A wax candle can never be cast.", "Una vela de cera no se puede moldear nunca."],
      ["It is made by a particular process, which I can illustrate in a minute or two: but I must not spend much time on it.", "Se hace con un proceso especial, que puedo mostrar en uno o dos minutos, aunque no debo dedicarle mucho tiempo."],
    ],
    [
      ["Here is a frame, with a number of moulds fastened in it.", "Aquí hay un bastidor con varios moldes sujetos."],
      ["The first thing to be done is to put a wick through them.", "Lo primero que hay que hacer es pasarles una mecha."],
      ["At the upper part there is a little bar placed across, which stretches the cotton and holds it in the mould.", "En la parte de arriba hay una barrita atravesada, que estira el algodón y lo sostiene dentro del molde."],
      ["The tallow is then melted, and the moulds are filled.", "Entonces se derrite el sebo y se llenan los moldes."],
      ["After a certain time, when the moulds are cool, the excess of tallow is poured off at one corner, and then cleaned off altogether, and the ends of the wick cut away.", "Pasado un tiempo, cuando los moldes están fríos, se vierte el sebo sobrante por una esquina, luego se limpia del todo y se cortan los extremos de la mecha."],
    ],
    {
      picture: "frame",
      caption: "The frame, cut open. The tallow stands a little over the moulds.",
      description: "Three moulds in a frame, each with a wick held by a bar across the top",
    },
    {
      table: [
        ["Candle", "Made by", "Weight", "Length", "Burns for", "Light", "Price of six"],
        ["Dip", "dipping the wick in tallow", "1.6 oz", "8 in", "5 hours", "0.8", "3 pence"],
        ["Mould", "pouring tallow in a frame", "2 oz", "9 in", "7 hours", "1", "5 pence"],
        ["Wax", "pouring wax over the wick", "2 oz", "10 in", "8 hours", "1.1", "2 shillings"],
      ],
      caption: "Six of each kind. These figures are made up.",
    },
    { picture: "volume", formula: true, description: "V equals one third of h times r squared" },
    [
      ["The flame is ◊ inches tall, and its tip is a cone.", "La llama mide ◊ pulgadas de alto, y su punta es un cono.", "the root of two"],
    ],
  ],
  // The words of each sentence, in order: text = pronunciation = what it means there. Several words are an expression,
  // and "…" stands for others in between. The rest have no meaning of their own: articles, pronouns, prepositions.
  words: [
    "must = mʌst = debemos; speak of = spiːk əv = hablar de; candles = ˈkændlz = velas; in commerce = ɪn ˈkɒmɜːs = en el comercio",
    "a couple of = ə ˈkʌpl əv = un par de; candles = ˈkændlz = velas; commonly = ˈkɒmənli = habitualmente; called = kɔːld = llamadas; dips = dɪps = velas de inmersión",
    "made of = meɪd əv = hechas de; lengths = leŋθs = trozos; cotton = ˈkɒtn = algodón; cut off = kʌt ɒf = cortados; hung up = hʌŋ ʌp = colgados; loop = luːp = lazo; dipped = dɪpt = sumergidos; melted = ˈmeltɪd = derretido; tallow = ˈtæləʊ = sebo; taken out = ˈteɪkən aʊt = sacados; again = əˈɡen = otra vez; cooled = kuːld = enfriados; then = ðen = luego; re-dipped = ˌriː ˈdɪpt = vueltos a sumergir; until = ənˈtɪl = hasta que; accumulation = əˌkjuːmjʊˈleɪʃn = acumulación; tallow = ˈtæləʊ = sebo; round = raʊnd = alrededor de; cotton = ˈkɒtn = algodón",
    "candle = ˈkændl = vela; you know = ju nəʊ = como saben; now = naʊ = ahora; greasy = ˈɡriːsi = grasienta; thing = θɪŋ = cosa; ordinary = ˈɔːdnri = común; tallow = ˈtæləʊ = sebo; candle = ˈkændl = vela; clean = kliːn = limpia; thing = θɪŋ = cosa; almost = ˈɔːlməʊst = casi; scrape off = skreɪp ɒf = raspar; pulverise = ˈpʌlvəraɪz = pulverizar; drops = drɒps = gotas; fall = fɔːl = caen; without = wɪˈðaʊt = sin; soiling = ˈsɔɪlɪŋ = ensuciar; anything = ˈeniθɪŋ = nada",
    "fat = fæt = grasa; tallow = ˈtæləʊ = sebo; first = fɜːst = primero; boiled = bɔɪld = hervido; quick-lime = ˈkwɪklaɪm = cal viva; made into = meɪd ˈɪntə = convertido en; soap = səʊp = jabón; then = ðen = luego; soap = səʊp = jabón; decomposed = ˌdiːkəmˈpəʊzd = descompuesto; sulphuric acid = sʌlˈfjʊərɪk ˈæsɪd = ácido sulfúrico; takes away = teɪks əˈweɪ = se lleva; lime = laɪm = cal; leaves = liːvz = deja; fat = fæt = grasa; re-arranged = ˌriːəˈreɪndʒd = reordenada; stearic acid = stiˈærɪk ˈæsɪd = ácido esteárico; whilst = waɪlst = mientras; a quantity of = ə ˈkwɒntəti əv = cierta cantidad de; glycerin = ˈɡlɪsərɪn = glicerina; produced = prəˈdjuːst = producida; at the same time = ət ðə seɪm taɪm = a la vez",
    "Glycerin = ˈɡlɪsərɪn = glicerina; absolutely = ˈæbsəluːtli = del todo; sugar = ˈʃʊɡə = azúcar; substance = ˈsʌbstəns = sustancia; similar to = ˈsɪmələ tuː = parecida a; sugar = ˈʃʊɡə = azúcar; comes out of = kʌmz aʊt əv = sale de; tallow = ˈtæləʊ = sebo; chemical = ˈkemɪkl = químico; change = tʃeɪndʒ = cambio",
    "oil = ɔɪl = aceite; then = ðen = luego; pressed out of = prest aʊt əv = extraído a presión de; see = siː = ven; here = hɪə = aquí; series = ˈsɪəriːz = serie; pressed = prest = prensados; cakes = keɪks = panes (bloques); shewing = ˈʃəʊɪŋ = que muestran; beautifully = ˈbjuːtɪfli = de maravilla; impurities = ɪmˈpjʊərətiz = impurezas; carried out = ˈkærid aʊt = arrastradas hacia afuera; oily = ˈɔɪli = aceitosa; part = pɑːt = parte; pressure = ˈpreʃə = presión; goes on = ɡəʊz ɒn = sigue; increasing = ɪnˈkriːsɪŋ = aumentando; at last = ət lɑːst = al final; left = left = queda; substance = ˈsʌbstəns = sustancia; melted = ˈmeltɪd = fundida; cast into = kɑːst ˈɪntə = moldeada en; candles = ˈkændlz = velas; here = hɪə = aquí; represented = ˌreprɪˈzentɪd = representadas",
    "how = haʊ = cómo; candles = ˈkændlz = velas; made = meɪd = hechas",
    "told = təʊld = hablé; dips = dɪps = velas de inmersión; shew = ʃəʊ = mostraré; how = haʊ = cómo; moulds = məʊldz = velas de molde; made = meɪd = hechas",
    "Let us = let ʌs = vamos a; imagine = ɪˈmædʒɪn = imaginar; any = ˈeni = cualquiera; candles = ˈkændlz = velas; made of = meɪd əv = hechas de; materials = məˈtɪəriəlz = materiales; can = kæn = se pueden; cast = kɑːst = moldear",
    "Cast = kɑːst = moldear; say = seɪ = dirán",
    "Why = waɪ = pero si, vamos; candle = ˈkændl = vela; thing = θɪŋ = cosa; melts = melts = se derrite; surely = ˈʃʊəli = seguro que; can = kæn = puedes; melt = melt = derretir; can = kæn = puedes; cast = kɑːst = moldear",
    "Not so = nɒt səʊ = no es así",
    "Candles = ˈkændlz = velas; cannot = ˈkænɒt = no se pueden; always = ˈɔːlweɪz = siempre; cast = kɑːst = moldear",
    "wax = wæks = cera; candle = ˈkændl = vela; never = ˈnevə = nunca; cast = kɑːst = moldear",
    "made = meɪd = hecha; particular = pəˈtɪkjʊlə = especial; process = ˈprəʊses = proceso; illustrate = ˈɪləstreɪt = mostrar; a minute or two = ə ˈmɪnɪt ɔː tuː = uno o dos minutos; must not = mʌst nɒt = no debo; spend = spend = dedicar; much = mʌtʃ = mucho; time = taɪm = tiempo",
    "Here = hɪə = aquí; frame = freɪm = bastidor; a number of = ə ˈnʌmbər əv = varios; moulds = məʊldz = moldes; fastened = ˈfɑːsnd = sujetos",
    "first = fɜːst = primera; thing = θɪŋ = cosa; done = dʌn = hacer; put … through = pʊt θruː = pasar por; wick = wɪk = mecha",
    "upper = ˈʌpə = de arriba; part = pɑːt = parte; little = ˈlɪtl = pequeña; bar = bɑː = barra; placed = pleɪst = colocada; across = əˈkrɒs = atravesada; stretches = ˈstretʃɪz = estira; cotton = ˈkɒtn = algodón; holds = həʊldz = sostiene; mould = məʊld = molde",
    "tallow = ˈtæləʊ = sebo; then = ðen = luego; melted = ˈmeltɪd = derretido; moulds = məʊldz = moldes; filled = fɪld = llenados",
    "certain = ˈsɜːtn = cierto; time = taɪm = tiempo; when = wen = cuando; moulds = məʊldz = moldes; cool = kuːl = fríos; excess = ɪkˈses = sobrante; tallow = ˈtæləʊ = sebo; poured off = pɔːd ɒf = vertido; corner = ˈkɔːnə = esquina; cleaned off = kliːnd ɒf = quitado, limpiado; altogether = ˌɔːltəˈɡeðə = del todo; ends = endz = extremos; wick = wɪk = mecha; cut away = kʌt əˈweɪ = cortados",
    "flame = fleɪm = llama; inches = ˈɪntʃɪz = pulgadas; tall = tɔːl = de alto; tip = tɪp = punta; cone = kəʊn = cono",
  ],
  // Ink on nothing, as the package has its drawings. What has data-drawn is in another color, which the page changes.
  pictures: {
    frame: `<svg viewBox="0 0 640 360" fill="none" stroke="currentColor" stroke-width="3">
      <path d="M60 70V330M580 70V330M40 330H600M60 100H580"/><path d="M90 60H550" stroke-width="7"/>
      ${[170, 320, 470].map((x) => `<path d="M${x - 34} 100V290Q${x - 34} 312 ${x} 318Q${x + 34} 312 ${x + 34} 290V100"/><path d="M${x} 60V318" stroke-dasharray="9 6"/>`).join("")}
      <path d="M62 86H578" data-drawn="#1f77b4" stroke-width="6"/>
      <g fill="currentColor" stroke="none" font-family="Besley" font-size="22"><text x="90" y="44">bar</text><text x="330" y="44">wick</text><text x="210" y="220">mould</text></g></svg>`,
    volume: `<svg viewBox="0 0 166 76" fill="currentColor" font-family="Besley" font-size="32"><g font-style="italic"><text x="4" y="48">V</text><text x="112" y="48">hr</text></g><text x="44" y="48">=</text><text x="82" y="30" font-size="26">1</text><text x="82" y="68" font-size="26">3</text><path d="M78 37h26v3H78z"/><text x="148" y="34" font-size="20">2</text></svg>`,
    root: `<svg viewBox="0 0 44 38" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M2 21l5-3 7 16L21 4h21"/><path d="M26 17q1-6 7-6 6 0 6 6 0 4-13 16h14" stroke-width="3.2"/></svg>`,
  },
};
