// Dashboard → Binku → Learn: a copy of the two topics made inside the app (Components/binku/learn/learn.config.js
// in Olympiad_App), so their preview plays like the app: the song (/public/binku/learn/<topic>.mp3) with each
// card as it is sung. Made by copying them over; copy again if the app's songs or times change.
export const BUILTIN_TOPICS: Record<string, { audioUrl: string; cards: { id: string; big: string; word: string; imageUrl: string; color: string; at: number }[] }> = {
  "alphabets": {
    "audioUrl": "/binku/learn/alphabets.mp3",
    "cards": [
      {
        "id": "a",
        "big": "Aa",
        "word": "A for Apple",
        "imageUrl": "/binku/learn/alphabets/a.webp",
        "color": "#4B2A94",
        "at": 0.7
      },
      {
        "id": "b",
        "big": "Bb",
        "word": "B for Ball",
        "imageUrl": "/binku/learn/alphabets/b.webp",
        "color": "#4B2A94",
        "at": 5.12
      },
      {
        "id": "c",
        "big": "Cc",
        "word": "C for Cat",
        "imageUrl": "/binku/learn/alphabets/c.webp",
        "color": "#4B2A94",
        "at": 10.17
      },
      {
        "id": "d",
        "big": "Dd",
        "word": "D for Dog",
        "imageUrl": "/binku/learn/alphabets/d.webp",
        "color": "#4B2A94",
        "at": 15.02
      },
      {
        "id": "e",
        "big": "Ee",
        "word": "E for Elephant",
        "imageUrl": "/binku/learn/alphabets/e.webp",
        "color": "#4B2A94",
        "at": 19.33
      },
      {
        "id": "f",
        "big": "Ff",
        "word": "F for Fish",
        "imageUrl": "/binku/learn/alphabets/f.webp",
        "color": "#4B2A94",
        "at": 24.56
      },
      {
        "id": "g",
        "big": "Gg",
        "word": "G for Giraffe",
        "imageUrl": "/binku/learn/alphabets/g.webp",
        "color": "#4B2A94",
        "at": 29.21
      },
      {
        "id": "h",
        "big": "Hh",
        "word": "H for Hen",
        "imageUrl": "/binku/learn/alphabets/h.webp",
        "color": "#4B2A94",
        "at": 35.13
      },
      {
        "id": "i",
        "big": "Ii",
        "word": "I for Ice cream",
        "imageUrl": "/binku/learn/alphabets/i.webp",
        "color": "#4B2A94",
        "at": 39.33
      },
      {
        "id": "j",
        "big": "Jj",
        "word": "J for Joker",
        "imageUrl": "/binku/learn/alphabets/j.webp",
        "color": "#4B2A94",
        "at": 42.8
      },
      {
        "id": "k",
        "big": "Kk",
        "word": "K for Kite",
        "imageUrl": "/binku/learn/alphabets/k.webp",
        "color": "#4B2A94",
        "at": 47.87
      },
      {
        "id": "l",
        "big": "Ll",
        "word": "L for Lion",
        "imageUrl": "/binku/learn/alphabets/l.webp",
        "color": "#4B2A94",
        "at": 52.24
      },
      {
        "id": "m",
        "big": "Mm",
        "word": "M for Monkey",
        "imageUrl": "/binku/learn/alphabets/m.webp",
        "color": "#4B2A94",
        "at": 56.44
      },
      {
        "id": "n",
        "big": "Nn",
        "word": "N for Nest",
        "imageUrl": "/binku/learn/alphabets/n.webp",
        "color": "#4B2A94",
        "at": 61.22
      },
      {
        "id": "o",
        "big": "Oo",
        "word": "O for Owl",
        "imageUrl": "/binku/learn/alphabets/o.webp",
        "color": "#4B2A94",
        "at": 66.03
      },
      {
        "id": "p",
        "big": "Pp",
        "word": "P for Parrot",
        "imageUrl": "/binku/learn/alphabets/p.webp",
        "color": "#4B2A94",
        "at": 71.41
      },
      {
        "id": "q",
        "big": "Qq",
        "word": "Q for Queen",
        "imageUrl": "/binku/learn/alphabets/q.webp",
        "color": "#4B2A94",
        "at": 76.42
      },
      {
        "id": "r",
        "big": "Rr",
        "word": "R for Rabbit",
        "imageUrl": "/binku/learn/alphabets/r.webp",
        "color": "#4B2A94",
        "at": 81.62
      },
      {
        "id": "s",
        "big": "Ss",
        "word": "S for Sun",
        "imageUrl": "/binku/learn/alphabets/s.webp",
        "color": "#4B2A94",
        "at": 87.74
      },
      {
        "id": "t",
        "big": "Tt",
        "word": "T for Train",
        "imageUrl": "/binku/learn/alphabets/t.webp",
        "color": "#4B2A94",
        "at": 92.33
      },
      {
        "id": "u",
        "big": "Uu",
        "word": "U for Umbrella",
        "imageUrl": "/binku/learn/alphabets/u.webp",
        "color": "#4B2A94",
        "at": 96.66
      },
      {
        "id": "v",
        "big": "Vv",
        "word": "V for Van",
        "imageUrl": "/binku/learn/alphabets/v.webp",
        "color": "#4B2A94",
        "at": 102.5
      },
      {
        "id": "w",
        "big": "Ww",
        "word": "W for Watch",
        "imageUrl": "/binku/learn/alphabets/w.webp",
        "color": "#4B2A94",
        "at": 107.32
      },
      {
        "id": "x",
        "big": "Xx",
        "word": "X for X-mas tree",
        "imageUrl": "/binku/learn/alphabets/x.webp",
        "color": "#4B2A94",
        "at": 112.78
      },
      {
        "id": "y",
        "big": "Yy",
        "word": "Y for Yak",
        "imageUrl": "/binku/learn/alphabets/y.webp",
        "color": "#4B2A94",
        "at": 118.48
      },
      {
        "id": "z",
        "big": "Zz",
        "word": "Z for Zebra",
        "imageUrl": "/binku/learn/alphabets/z.webp",
        "color": "#4B2A94",
        "at": 122.2
      }
    ]
  },
  "counting": {
    "audioUrl": "/binku/learn/counting.mp3",
    "cards": [
      {
        "id": "n1",
        "big": "One",
        "word": "",
        "imageUrl": "/binku/learn/counting/n1.webp",
        "color": "#F20D16",
        "at": 0
      },
      {
        "id": "n2",
        "big": "Two",
        "word": "",
        "imageUrl": "/binku/learn/counting/n2.webp",
        "color": "#0166F3",
        "at": 3.08
      },
      {
        "id": "n3",
        "big": "Three",
        "word": "",
        "imageUrl": "/binku/learn/counting/n3.webp",
        "color": "#FDC504",
        "at": 6.31
      },
      {
        "id": "n4",
        "big": "Four",
        "word": "",
        "imageUrl": "/binku/learn/counting/n4.webp",
        "color": "#37C303",
        "at": 10.31
      },
      {
        "id": "n5",
        "big": "Five",
        "word": "",
        "imageUrl": "/binku/learn/counting/n5.webp",
        "color": "#FB2297",
        "at": 14.26
      },
      {
        "id": "n6",
        "big": "Six",
        "word": "",
        "imageUrl": "/binku/learn/counting/n6.webp",
        "color": "#9C1EF3",
        "at": 19.25
      },
      {
        "id": "n7",
        "big": "Seven",
        "word": "",
        "imageUrl": "/binku/learn/counting/n7.webp",
        "color": "#FC6C01",
        "at": 23.84
      },
      {
        "id": "n8",
        "big": "Eight",
        "word": "",
        "imageUrl": "/binku/learn/counting/n8.webp",
        "color": "#04B7FC",
        "at": 28.31
      },
      {
        "id": "n9",
        "big": "Nine",
        "word": "",
        "imageUrl": "/binku/learn/counting/n9.webp",
        "color": "#E90C0B",
        "at": 32.86
      },
      {
        "id": "n10",
        "big": "Ten",
        "word": "",
        "imageUrl": "/binku/learn/counting/n10.webp",
        "color": "#FC1C9B",
        "at": 35.28
      }
    ]
  }
};
