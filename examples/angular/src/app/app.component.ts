import { AsyncPipe, KeyValuePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GunService, on$ } from './gun.service';

// Todo list: each todo is one field of a node. Click a todo to delete it.
@Component({
  selector: 'app-root',
  imports: [AsyncPipe, KeyValuePipe, FormsModule],
  template: `
    <form (ngSubmit)="add()">
      <input [(ngModel)]="newTodo" name="newTodo" placeholder="New TODO" />
      <button [disabled]="!newTodo.trim()">Add</button>
    </form>
    <ul>
      @for (todo of todos$ | async | keyvalue; track todo.key) {
        <li (click)="delete(todo.key)">{{ todo.value }}</li>
      }
    </ul>
  `,
})
export class AppComponent {
  private readonly todos = inject(GunService).gun.get('angular/todos');
  readonly todos$ = on$(this.todos);
  newTodo = '';

  add() {
    if (this.newTodo.trim()) {
      this.todos.get(crypto.randomUUID()).put(this.newTodo as never);
      this.newTodo = '';
    }
  }

  delete(key: string) {
    this.todos.get(key).put(null as never);
  }
}
