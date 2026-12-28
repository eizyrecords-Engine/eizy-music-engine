const test = require('node:test')
const assert = require('node:assert/strict')
const {inflateSync} = require('node:zlib')
const {read} = require('../studio/harmony-chord-ocr.js')
const {fromText} = require('../studio/harmony-symbols.js')

// Synthetic isolated labels printed in Open Sans Bold, a family absent
// from both training sets. The fixture stores only compressed 1-bit ink.
function parse(encoded, count, useRgba = false) {
  const width=140*count, height=120, pixels=new Uint8Array(width*height)
  const packed=inflateSync(Buffer.from(encoded,'base64'))
  for(let i=0;i<pixels.length;i++)pixels[i]=packed[i>>3]>>(7-i%8)&1
  const gap=22*.44
  const staff={top:80+gap*2.25, gap, left:0,right:width,notes:
    Array.from({length:count},(_,i)=>({x:35+140*i,at:i,dur:1,midi:60}))}
  const systems=[staff]
  const rgba=useRgba?Uint8Array.from({length:pixels.length*4},(_,i)=>
    i%4===3?255:pixels[i>>2]?0:255):undefined
  const ink=read({pixels:useRgba?undefined:pixels,rgba,width,height,systems})
  return fromText(ink,{beats:count,scan:{systems}}).map(c=>[c.name,c.at])
}

// D-7   E−7   G7alt   Bdim7   Fmaj7   N.C.
test('Jazz chord signs and explicit no-chord marks',()=>{
  const line='eJztlTGOm0AUhgdR0OE2BTLX2AKZ3GbbsVIskbIeVi7SRPgIuQqIwl18hUEu0kWgNKyEmAxs5JmH0RKtrC2i/5MoePr9vmHeYBgDAAAAAAAAAAAAAAAAAAAA/xlOTm/L9Drjv9bA61jckYrImappJeypSOTOUYtMzBtbrEV7iXzx2YqszesXRY76rkWF9QhCjk80FflUFEsiUiy8EgkictVhKqrHBxQTEYuNaOfr5RCRl7I7IuL6opGCBXQo/EVkYp7124uo/Ui6uDlLpiKHilIWhcWxtSL8sfz2XJuYx+5Pae8zsxPCvvlH0YqxKK5OtqhW5UG1tkioQtm9H3zaZBRxUtEzomdZi+7C6mgtUMhB1JnYIJJaZHo/ZDOiyWE+9S4VhWnCGntGojqXh3VkYl6XNNKze3/6MSOilUGU2gUt4hNRU5WZFl1KXsdHkVngjOhU0Aofx09FdUhEfFtoUWBiWlRLlVk7sf01I8pJhZvT+lfkpjKmos8vItNFn49Ki0xmRnTYX4lWNLJ/kslENGxdYGKD6HzMrJ3g/fR4r1I6+hlR+SR5U1op/nyeEX0lot2H2iVd1GQiw/Fek4Kr9rloSus9Evo90iITG0UqsxbId5H4aTfWf6pLImcUFbZILos2UUxF7WT0gyigFeWmmy0R5Y+DyMTGw/A7sz5IfBOEc9+sm/Dqh++WrJcjt2H3XqJuOXIbkuUIAAAAAAAAAADwJv4AjKoXdQ=='
  const expected=['Dm7', 'Em7', 'G7alt', 'Bdim7', 'Fmaj7', 'N.C.'].map((name,at)=>[name,at])
  assert.deepEqual(parse(line,6),expected)
  assert.deepEqual(parse(line,6,true),expected)
})

// Allegro   Andante   Fine   Bridge   Chorus   Dolce
test('Reject directions and section headings',()=>{
  const line='eJztlTFu2zAUhilo0CZeQLEO0UUGhOoqPQKLLloSMfDgLZoLBO5V5GrQFl+gKEhoyEohi4oIYim3IkUqhdOgS4H3bSSe32f+fqQRAgAAAAAAAAAAAAAAAAAAAAAAAP4bwmi951NrSdYViVdZ6xeaOBW9K8LUEQWDcFoUFcrtNjeuSJW8WvRBi9wTFcw5kSdXIuaKhpWoWomcJqgQTjD+WiQckbcSxbOIzSLXg4grCr66IpK7om9hhKn8zPt556o60edd/46PU4hnETnR3upCTsn1UQa6U0CvRHx7IOJGl6TxbTXEC9H3MMq4/NLqfK6YPMr9kD2NGZtFsh7tE8lE1jLWQ4JR3GfHkXTSiLJjPRTmUP6dErWnuNGdEia53A3Zj2Ehai1RwcZENgdLNBR8IJ0uI2nBV6L8qYzxxoi6tqGbNGf5r0Zq6rrH0hb127ZRJUa0STsuSMeMqOMNNWsUlEr0qdxgPO/kgrc13SRKRGYRf9xbIiG2XIkSI4pS0THS6TMStW6oWIhkGBVPpyjEpgtvd7tRiQp9Iv6owz93IWx7bA6ZnpBJxLqKiEV0TImkI+pGV7RfitBKlCtRPbwgKiwRWoiwvItyb4hMdLJX0ZXn6JARUVfE6z41X5dO0SmRnmeSnKMzn8H+JKIRDucdkfC2uVMi8WdRz7ZtjRwRV6LAlAhuiUIlytoxCnS6LOFcliq6xT3izngLpsZ7MOOtniA1zlVh7lEhnPHe+A9RzGXkzxfWY+lv0U1sRNy5R0pUj1iL1KOqLqgSjaZkurCZLcKtvPfmH3YSsef9gxJhI2K2qGLJdSMDk8wYTU/O+4/6fSno+QmqkEWwo+ivwevH9iKB84/6KsK3iMo3iHB8ucbFl5drVgTj5RoXb/Uf+gr8/nINAAAAAAAAAAAAAPwbfgK11ZzO'
  const expected=[].map((name,at)=>[name,at])
  assert.deepEqual(parse(line,6),expected)
  assert.deepEqual(parse(line,6,true),expected)
})

// F#7   Bb7   Gm7b5   C/E   C7b9   G13
test('Accidentals, extensions and slash bass',()=>{
  const line='eJztlbGO00AQhmcxYhpk0yKFmHe4xogTfhxaIwpcRMSnK64jr7QhxdHxCDdWipRei8ZIIcs6Es7OJKI40SDNJyWSJzvzrbx/bABFURRFURRFURRFURRFURRFURTlP4YuFY19TNcJ3Kc738SVpaXMszXL8fPT4n5qohnvgc/LgcwQz3XIroPouRSREJnxdybK3TXvMT6Ikn1UyYcc4+tRtBUiR8hEyfh7GYtKV/CexJcD4SGqlEPJrgFhZjEuQOUIUrZkPX5/iJYtXhfEevArVIRfosrixfLJnIv8kHFR1TV8SfNsMUD/cBLVYSwXNeC6u3hODZ/Eds9FzlsmygD9Hnq/mipOisIE5+/jOQ7eS9ErywohDN7OpOgArV+5SMTPKChIisKhMNH+Jd9/EPV0zabkd6u5abffpzC4MFaIDPW7OEL9cBbvNw0zh9S1VAhRNjfrzf1fRbbdShGP9y/v2P5DGFqqpShN1hv7bhIZItaTQWLbthMiHm/jHds/VHVLFZuSjKKbzekWO2PPRE1L8Vm7AoGFDOFtw/Z/FDm25DaIMBbVUoQNClF9LrqSoqEXos1RtP023eI6uSDqKQ7VosCnZyI2NoTBr9mYxAdRZvzq9Aj60chHUAZ+Ex9+OaB8BH0EISIhMn9EU1xzKTJHURzn/JKIjQ2vie7GsorHLE3NA04bynYgXhOHFLrbeE7mMGH/I0VRFEVRFEVRFEVRlH/Bb1fyE3c='
  const expected=['F#7', 'Bb7', 'Gm7b5', 'C/E', 'C7b9', 'G13'].map((name,at)=>[name,at])
  assert.deepEqual(parse(line,6),expected)
  assert.deepEqual(parse(line,6,true),expected)
})
