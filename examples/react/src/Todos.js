// Todo list example: items are stored in GUN under 'todos'; clicking an item deletes it.

import React, { Component }  from 'react'
import './style.css'

// Turn the node into a list of {key, val}, without deleted items (null) and metadata ('_').
const formatTodos = todos => Object.keys(todos || {})
  .map(key => ({ key, val: todos[key] }))
  .filter(todo => Boolean(todo.val) && todo.key !== '_')

export default class Todos extends Component {
  constructor({gun}) {
    super()
    this.gun = gun.get('todos');
    this.state = {newTodo: '', todos: []}
  }

  componentDidMount() {
    this.gun.on(todos => this.setState({
      todos: formatTodos(todos)
    }))
  }

  add = event => {
    event.preventDefault()
    if (!this.state.newTodo) return
    this.gun.get(String.random()).put(this.state.newTodo)
    this.setState({newTodo: ''})
  }

  del = key => this.gun.get(key).put(null)

  handleChange = event => this.setState({ newTodo: event.target.value})

  render() {
    return <div>
      <form onSubmit={this.add}>
        <input value={this.state.newTodo} onChange={this.handleChange} />
        <button onClick={this.add}>Add</button>
      </form>
      <br />
      <ul>
        {this.state.todos.map(todo => <li key={todo.key} onClick={() => this.del(todo.key)}>{todo.val}</li>)}
      </ul>
    </div>
  }
}

